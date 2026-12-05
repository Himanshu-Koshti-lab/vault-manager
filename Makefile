# Run Vault Manager in the local kind cluster (see deploy/ and the README's "Kubernetes (kind)" section).
#   make pgaas-token      store the app token a PGaas admin issued (once; asks for it, does not echo it)
#   make deploy           build image → load into kind → create secrets → apply → wait (the database comes from PGaas)
#   make move-to-pgaas    once, for an install from before 1.6.0: copy its own Postgres into PGaas, then switch
#   make port-forward     open http://localhost:8103
#   make admin-password   print the generated admin password
#   make undeploy         delete the namespace (the database stays in PGaas)

KIND_CLUSTER ?= learn
NS           := vault-manager
VERSION      := 1.6.0
IMAGE        := vault-manager:$(VERSION)
LOCAL_PORT   ?= 8103
SHELL        := /bin/bash

.PHONY: image kind-load secrets pgaas-token check-token check-moved deploy move-to-pgaas status port-forward admin-password undeploy

image:
	docker build -t $(IMAGE) .

kind-load: image
	kind load docker-image $(IMAGE) --name $(KIND_CLUSTER)

## Random keys and passwords, created once and never regenerated: a new master key could not decrypt
## the secrets already stored. The database password is not here: it comes from PGaas (Secret vault-manager-db).
secrets:
	@kubectl apply -f deploy/00-namespace.yaml >/dev/null
	@if kubectl -n $(NS) get secret vault-manager-secrets >/dev/null 2>&1; then echo "secret/vault-manager-secrets exists, keeping it"; else \
	  kubectl -n $(NS) create secret generic vault-manager-secrets \
	    --from-literal=VAULT_MASTER_KEY=$$(openssl rand -base64 32) \
	    --from-literal=VAULT_JWT_SECRET=$$(openssl rand -hex 32) \
	    --from-literal=VAULT_ADMIN_PASSWORD=$$(openssl rand -hex 12); fi

## The token from PGaas → Registry → vault-manager/dev → issue token. pgaas-agent uses it to ask for the database.
pgaas-token:
	@kubectl apply -f deploy/00-namespace.yaml >/dev/null
	@printf "PGaas app token for vault-manager/dev: "; stty -echo 2>/dev/null; read token; stty echo 2>/dev/null; echo; \
	  test -n "$$token" || { echo "no token given"; exit 1; }; \
	  kubectl -n $(NS) create secret generic vault-manager-pgaas-token --from-literal=PGAAS_TOKEN="$$token" \
	    --dry-run=client -o yaml | kubectl apply -f - >/dev/null && echo "secret/vault-manager-pgaas-token saved"
	@kubectl -n $(NS) rollout restart deploy/vault-manager-pgaas-agent >/dev/null 2>&1 || true

check-token:
	@kubectl -n $(NS) get secret vault-manager-pgaas-token >/dev/null 2>&1 || \
	  { echo "No PGaas app token yet: ask a PGaas admin to issue one for vault-manager/dev, then run: make pgaas-token"; exit 1; }

## An install from before 1.6.0 keeps its data in its own Postgres: copy it to PGaas first, or deploy would start
## Vault Manager on an empty database.
check-moved:
	@if kubectl -n $(NS) get statefulset postgres >/dev/null 2>&1 && \
	    [ "$$(kubectl get namespace $(NS) -o jsonpath='{.metadata.labels.pgaas/database}')" != moved ]; then \
	  echo "This install still keeps its data in its own Postgres. Run 'make move-to-pgaas' first (once)."; exit 1; fi

move-to-pgaas: kind-load secrets check-token
	scripts/move-to-pgaas.sh

deploy: kind-load secrets check-token check-moved
	@# Same image tag after a rebuild: if it was already running, restart it so the pods pick up the new image.
	@existed=$$(kubectl -n $(NS) get deploy/vault-manager -o name 2>/dev/null); \
	  kubectl apply -f deploy/ && \
	  if [ -n "$$existed" ]; then kubectl -n $(NS) rollout restart deploy/vault-manager; fi
	kubectl -n $(NS) rollout status deploy/vault-manager-pgaas-agent --timeout=120s
	@# The pods wait for the Secret vault-manager-db, which pgaas-agent writes once PGaas sends the credentials.
	kubectl -n $(NS) rollout status deploy/vault-manager --timeout=300s || \
	  { echo "Still waiting for the database: kubectl -n $(NS) logs deploy/vault-manager-pgaas-agent"; exit 1; }
	@echo "Now: make port-forward  ->  http://localhost:$(LOCAL_PORT)   (user admin, password: make admin-password)"

status:
	kubectl -n $(NS) get pods,svc,pvc -o wide
	@db=$$(kubectl -n $(NS) get secret vault-manager-db -o jsonpath='{.data.PGDATABASE}' 2>/dev/null | base64 -d); \
	  echo "database: $${db:-not delivered yet (kubectl -n $(NS) logs deploy/vault-manager-pgaas-agent)}"

port-forward:
	kubectl -n $(NS) port-forward svc/vault-manager $(LOCAL_PORT):8080

admin-password:
	@kubectl -n $(NS) get secret vault-manager-secrets -o jsonpath='{.data.VAULT_ADMIN_PASSWORD}' | base64 -d; echo

undeploy:
	kubectl delete namespace $(NS) --ignore-not-found
