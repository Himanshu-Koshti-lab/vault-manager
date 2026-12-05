# Run Vault Manager in the local kind cluster (see deploy/ and the README's "Kubernetes (kind)" section).
#   make deploy           build image → load into kind → create secrets → apply → wait
#   make port-forward     open http://localhost:8103
#   make admin-password   print the generated admin password
#   make undeploy         delete everything, data included

KIND_CLUSTER ?= learn
NS           := vault-manager
VERSION      := 1.4.0
IMAGE        := vault-manager:$(VERSION)
LOCAL_PORT   ?= 8103

.PHONY: image kind-load secrets deploy status port-forward admin-password undeploy

image:
	docker build -t $(IMAGE) .

kind-load: image
	kind load docker-image $(IMAGE) --name $(KIND_CLUSTER)

## Random keys and passwords, created once and never regenerated: a new master key could not decrypt
## the secrets already stored, and Postgres keeps its first password.
secrets:
	@kubectl apply -f deploy/00-namespace.yaml >/dev/null
	@if kubectl -n $(NS) get secret vault-manager-secrets >/dev/null 2>&1; then echo "secret/vault-manager-secrets exists, keeping it"; else \
	  kubectl -n $(NS) create secret generic vault-manager-secrets \
	    --from-literal=VAULT_MASTER_KEY=$$(openssl rand -base64 32) \
	    --from-literal=VAULT_JWT_SECRET=$$(openssl rand -hex 32) \
	    --from-literal=VAULT_ADMIN_PASSWORD=$$(openssl rand -hex 12) \
	    --from-literal=VAULT_DB_PASSWORD=$$(openssl rand -hex 24); fi

deploy: kind-load secrets
	@# Same image tag after a rebuild: if it was already running, restart it so the pods pick up the new image.
	@existed=$$(kubectl -n $(NS) get deploy/vault-manager -o name 2>/dev/null); \
	  kubectl apply -f deploy/ && \
	  if [ -n "$$existed" ]; then kubectl -n $(NS) rollout restart deploy/vault-manager; fi
	kubectl -n $(NS) rollout status statefulset/postgres --timeout=180s
	kubectl -n $(NS) rollout status deploy/vault-manager --timeout=300s
	@echo "Now: make port-forward  ->  http://localhost:$(LOCAL_PORT)   (user admin, password: make admin-password)"

status:
	kubectl -n $(NS) get pods,svc,pvc -o wide

port-forward:
	kubectl -n $(NS) port-forward svc/vault-manager $(LOCAL_PORT):8080

admin-password:
	@kubectl -n $(NS) get secret vault-manager-secrets -o jsonpath='{.data.VAULT_ADMIN_PASSWORD}' | base64 -d; echo

undeploy:
	kubectl delete namespace $(NS) --ignore-not-found
