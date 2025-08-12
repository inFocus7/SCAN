#!/bin/bash

kind delete cluster --name ksa-dev
kind create cluster --name ksa-dev

kubectl apply -f deploy/k8s/namespace.yaml
kubectl apply -f deploy/k8s/nats.yaml
kubectl apply -f deploy/k8s/postgres.yaml
kubectl apply -f deploy/k8s/secrets.example.yaml

KIND_CLUSTER=ksa-dev REPO=ghcr.io/infocus7 VERSION=v0.1.0 VITE_BACKEND_URL=http://localhost:8080 make kind-build-and-load

kubectl apply -f deploy/k8s/backend.yaml
kubectl apply -f deploy/k8s/controller.yaml
kubectl apply -f deploy/k8s/web.yaml

# port-forward
# kubectl -n ksa port-forward svc/ksa-backend 8080:80 &
# kubectl -n ksa port-forward svc/ksa-web 8081:80 &
