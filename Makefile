# Run Vault Manager in the local kind cluster (see deploy/ and the README's "Kubernetes (kind)" section).
# ENV picks the environment (default dev): namespace infra-$(ENV), shared with PGaas; manifests deploy/overlays/$(ENV)/.
#   make pgaas-token      store the app token a PGaas admin issued (once; asks for it, does not echo it)
#   make deploy           build image → load into kind → create secrets → apply → wait (the database comes from PGaas)
#   make agent-image      build vault-agent, which other apps run as an init container, and load it into kind
#   make port-forward     open http://localhost:8103
#   make admin-password   print the generated admin password
#   make undeploy         delete Vault Manager and its keys (the shared namespace and the database in PGaas stay)

KIND_CLUSTER ?= learn
ENV          ?= dev
NS           := infra-$(ENV)
OVERLAY      := deploy/overlays/$(ENV)
# Stop early on an environment without an overlay (make deploy ENV=stage).
ifeq ($(wildcard $(OVERLAY)/kustomization.yaml),)
$(error No overlay for ENV=$(ENV): see deploy/overlays/)
endif
VERSION      := 3.0.0
IMAGE        := vault-manager:$(VERSION)
# The init container other apps use to read their secrets (agent/, docs/kubernetes-access.md).
AGENT_IMAGE  := vault-agent:1.0.0
# Local port (dev is the only environment).
LOCAL_PORT   ?= 8103
SHELL        := /bin/bash

.PHONY: image agent-image kind-load secrets pgaas-token check-token deploy status port-forward admin-password undeploy

image:
	docker build -t $(IMAGE) .

agent-image:
	docker build -t $(AGENT_IMAGE) agent
	kind load docker-image $(AGENT_IMAGE) --name $(KIND_CLUSTER)

kind-load: image
	kind load docker-image $(IMAGE) --name $(KIND_CLUSTER)

## Random keys and passwords, created once and never regenerated: a new master key could not decrypt
## the secrets already stored. The database password is not here: it comes from PGaas (Secret vault-manager-db).
secrets:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@if kubectl -n $(NS) get secret vault-manager-secrets >/dev/null 2>&1; then echo "secret/vault-manager-secrets exists, keeping it"; else \
	  kubectl -n $(NS) create secret generic vault-manager-secrets \
	    --from-literal=VAULT_MASTER_KEY=$$(openssl rand -base64 32) \
	    --from-literal=VAULT_JWT_SECRET=$$(openssl rand -hex 32) \
	    --from-literal=VAULT_ADMIN_PASSWORD=$$(openssl rand -hex 12); fi

## The token from PGaas → Registry → vault-manager/dev → issue token. pgaas-agent uses it to ask for the database.
pgaas-token:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "PGaas app token for vault-manager/$(ENV): "; stty -echo 2>/dev/null; read token; stty echo 2>/dev/null; echo; \
	  test -n "$$token" || { echo "no token given"; exit 1; }; \
	  kubectl -n $(NS) create secret generic vault-manager-pgaas-token --from-literal=PGAAS_TOKEN="$$token" \
	    --dry-run=client -o yaml | kubectl apply -f - >/dev/null && echo "secret/vault-manager-pgaas-token saved"
	@kubectl -n $(NS) rollout restart deploy/vault-manager >/dev/null 2>&1 || true

check-token:
	@kubectl -n $(NS) get secret vault-manager-pgaas-token >/dev/null 2>&1 || \
	  { echo "No PGaas app token yet: ask a PGaas admin to issue one for vault-manager/$(ENV), then run: make pgaas-token"; exit 1; }

deploy: kind-load secrets check-token
	@# Same image tag after a rebuild: if it was already running, restart it so the pods pick up the new image.
	@existed=$$(kubectl -n $(NS) get deploy/vault-manager -o name 2>/dev/null); \
	  kubectl apply -k $(OVERLAY) && \
	  if [ -n "$$existed" ]; then kubectl -n $(NS) rollout restart deploy/vault-manager; fi
	@# pgaas-agent used to be a Deployment of its own; it is a sidecar in Vault Manager's pod now, so the old one goes.
	@kubectl -n $(NS) delete deploy/vault-manager-pgaas-agent --ignore-not-found >/dev/null
	@# The pods wait for the Secret vault-manager-db, which its pgaas-agent sidecar writes once PGaas sends the credentials.
	kubectl -n $(NS) rollout status deploy/vault-manager --timeout=300s || \
	  { echo "Still waiting for the database: kubectl -n $(NS) logs deploy/vault-manager -c pgaas-agent"; exit 1; }
	@echo "Now: make port-forward ENV=$(ENV)  ->  http://localhost:$(LOCAL_PORT)   (user admin, password: make admin-password ENV=$(ENV))"

status:
	kubectl -n $(NS) get pods,svc,pvc -o wide
	@db=$$(kubectl -n $(NS) get secret vault-manager-db -o jsonpath='{.data.PGDATABASE}' 2>/dev/null | base64 -d); \
	  echo "database: $${db:-not delivered yet (kubectl -n $(NS) logs deploy/vault-manager -c pgaas-agent)}"

port-forward:
	kubectl -n $(NS) port-forward svc/vault-manager $(LOCAL_PORT):8080

admin-password:
	@kubectl -n $(NS) get secret vault-manager-secrets -o jsonpath='{.data.VAULT_ADMIN_PASSWORD}' | base64 -d; echo

## The namespace is shared with the other infra apps, so only Vault Manager's own objects go. Deleting
## vault-manager-secrets loses the master key: the secrets stored in the database can no longer be decrypted.
undeploy:
	kubectl -n $(NS) delete -k deploy/base --ignore-not-found
	kubectl -n $(NS) delete secret/vault-manager-secrets secret/vault-manager-pgaas-token secret/vault-manager-db --ignore-not-found
