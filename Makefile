# Configurable via environment: `REPO=ghcr.io/infocus7 VERSION=v0.1.0 make build`
REPO ?= ghcr.io/infocus7
VERSION ?= v0.1.0
KIND_CLUSTER ?= kind

IMAGES := backend controller web

.PHONY: build
build: ## Build all Docker images
	@set -e; \
	for img in $(IMAGES); do \
	  echo "[build] $$img -> $(REPO)/scan-$$img:$(VERSION)"; \
	  if [ "$$img" = "web" ]; then \
	    docker build --build-arg VITE_BACKEND_URL=$${VITE_BACKEND_URL:-} -t $(REPO)/scan-$$img:$(VERSION) ./$$img; \
	  else \
	    docker build -t $(REPO)/scan-$$img:$(VERSION) ./$$img; \
	  fi; \
	done

.PHONY: kind-load
kind-load: ## Load built images into kind cluster
	@set -e; \
	for img in $(IMAGES); do \
	  echo "[kind-load] $(REPO)/scan-$$img:$(VERSION) -> cluster $(KIND_CLUSTER)"; \
	  kind load docker-image $(REPO)/scan-$$img:$(VERSION) --name $(KIND_CLUSTER); \
	done

.PHONY: kind-build-and-load
kind-build-and-load: build kind-load ## Build images and load into kind

.PHONY: helm-install
helm-install: ## Install all charts into namespace scan
	helm upgrade --install scan-backend charts/backend -n scan --create-namespace
	helm upgrade --install scan-controller charts/controller -n scan
	helm upgrade --install scan-web charts/web -n scan

.PHONY: helm-uninstall
helm-uninstall: ## Uninstall all charts from namespace scan
	helm uninstall scan-backend -n scan || true
	helm uninstall scan-controller -n scan || true
	helm uninstall scan-web -n scan || true

.PHONY: pf
pf: ## Port-forward backend:8080 and web:8081
	- kubectl -n scan port-forward svc/scan-backend 8080:80 &
	- kubectl -n scan port-forward svc/scan-web 8081:80 &

.PHONY: print
print: ## Print resolved variables
	@echo REPO=$(REPO)
	@echo VERSION=$(VERSION)
	@echo KIND_CLUSTER=$(KIND_CLUSTER)

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"}; /^[a-zA-Z0-9_-]+:.*?##/ {printf "\033[36m%-24s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)


