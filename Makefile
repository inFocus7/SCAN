# Configurable via environment: `REPO=ghcr.io/infocus7 VERSION=v0.1.0 make build`
REPO ?= ghcr.io/infocus7
VERSION ?= v0.1.0
KIND_CLUSTER ?= kind

IMAGES := backend controller web

.PHONY: build
build: ## Build all Docker images
	@set -e; \
	for img in $(IMAGES); do \
	  echo "[build] $$img -> $(REPO)/ksa-$$img:$(VERSION)"; \
	  if [ "$$img" = "web" ]; then \
	    docker build --build-arg VITE_BACKEND_URL=$${VITE_BACKEND_URL:-} -t $(REPO)/ksa-$$img:$(VERSION) ./$$img; \
	  else \
	    docker build -t $(REPO)/ksa-$$img:$(VERSION) ./$$img; \
	  fi; \
	done

.PHONY: kind-load
kind-load: ## Load built images into kind cluster
	@set -e; \
	for img in $(IMAGES); do \
	  echo "[kind-load] $(REPO)/ksa-$$img:$(VERSION) -> cluster $(KIND_CLUSTER)"; \
	  kind load docker-image $(REPO)/ksa-$$img:$(VERSION) --name $(KIND_CLUSTER); \
	done

.PHONY: kind-build-and-load
kind-build-and-load: build kind-load ## Build images and load into kind

.PHONY: print
print: ## Print resolved variables
	@echo REPO=$(REPO)
	@echo VERSION=$(VERSION)
	@echo KIND_CLUSTER=$(KIND_CLUSTER)

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"}; /^[a-zA-Z0-9_-]+:.*?##/ {printf "\033[36m%-24s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)


