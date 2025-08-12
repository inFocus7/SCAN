#!/bin/bash

kind delete cluster --name scan-dev
kind create cluster --name scan-dev

kubectl apply -f deploy/k8s/namespace.yaml
kubectl apply -f deploy/k8s/nats.yaml
kubectl apply -f deploy/k8s/postgres.yaml
kubectl apply -f deploy/k8s/secrets.example.yaml

KIND_CLUSTER=scan-dev REPO=ghcr.io/infocus7 VERSION=v0.1.0 VITE_BACKEND_URL=http://localhost:8080 make kind-build-and-load

kubectl apply -f deploy/k8s/backend.yaml
kubectl apply -f deploy/k8s/controller.yaml
kubectl apply -f deploy/k8s/web.yaml

# wait for controller deployment to be ready
kubectl wait --for=condition=available --timeout=180s deployment/scan-controller -n scan
kubectl wait --for=condition=available --timeout=180s deployment/scan-backend -n scan
kubectl wait --for=condition=available --timeout=180s deployment/scan-web -n scan

# Add demo resources (10 namespaces, rand(0-7) deployments, rand(1-5) replicas, rand(1-3) containers)
rand_range() {
  local min=$1
  local max=$2
  echo $(( RANDOM % (max - min + 1) + min ))
}

echo "Creating demo namespaces and workloads..."
for i in $(seq 1 10); do
  ns="demo-ns-$(printf "%02d" "$i")"
  echo "- Creating namespace: $ns"
  kubectl create namespace "$ns" >/dev/null 2>&1 || true

  num_deployments=$(rand_range 0 7)
  if [ "$num_deployments" -gt 0 ]; then
    echo "  - Generating $num_deployments deployments"
  else
    echo "  - No deployments in $ns"
  fi

  if [ "$num_deployments" -gt 0 ]; then
    for d in $(seq 1 "$num_deployments"); do
      dep="demo-dep-$(printf "%02d" "$d")"
      replicas=$(rand_range 1 5)
      num_containers=$(rand_range 1 3)

      # build containers YAML
      containers_yaml=$(cat <<EOF
        - name: web
          image: "nginx:alpine"
          ports:
            - containerPort: 80
EOF
)
      if [ "$num_containers" -gt 1 ]; then
        for c in $(seq 2 "$num_containers"); do
          containers_yaml+=$(cat <<EOF
        - name: sidecar-$c
          image: "busybox:1.36"
          command:
            - sh
            - -c
            - sleep 3600
EOF
)
        done
      fi

      echo "    - Applying deployment $dep (replicas=$replicas, containers=$num_containers)"
      cat <<EOF | kubectl apply -f - >/dev/null
apiVersion: apps/v1
kind: Deployment
metadata:
  name: $dep
  namespace: $ns
  labels:
    app: $dep
spec:
  replicas: $replicas
  selector:
    matchLabels:
      app: $dep
  template:
    metadata:
      labels:
        app: $dep
    spec:
      containers:
$containers_yaml
EOF
    done
  fi
done

# Create rogue pods in default namespace
num_rogue_pods=$(rand_range 0 5)
if [ "$num_rogue_pods" -gt 0 ]; then
  echo "Creating $num_rogue_pods rogue pod(s) in default namespace..."
  for r in $(seq 1 "$num_rogue_pods"); do
    pod_name="rogue-pod-$(printf "%02d" "$r")"
    cat <<EOF | kubectl apply -f - >/dev/null
apiVersion: v1
kind: Pod
metadata:
  name: $pod_name
  namespace: default
  labels:
    app: $pod_name
spec:
  restartPolicy: Always
  containers:
    - name: rogue
      image: "busybox:1.36"
      command: ["sh","-c","sleep 3600"]
EOF
  done
else
  echo "No rogue pods created in default namespace"
fi

# Create rogue namespaces, each with a single rogue pod
num_rogue_namespaces=$(rand_range 0 2)
if [ "$num_rogue_namespaces" -gt 0 ]; then
  echo "Creating $num_rogue_namespaces rogue namespace(s)..."
  for rns in $(seq 1 "$num_rogue_namespaces"); do
    rns_name="rogue-ns-$(printf "%02d" "$rns")"
    echo "- Creating rogue namespace: $rns_name"
    kubectl create namespace "$rns_name" >/dev/null 2>&1 || true
    cat <<EOF | kubectl apply -f - >/dev/null
apiVersion: v1
kind: Pod
metadata:
  name: rogue-pod
  namespace: $rns_name
  labels:
    app: rogue-pod
spec:
  restartPolicy: Always
  containers:
    - name: rogue
      image: "busybox:1.36"
      command: ["sh","-c","sleep 3600"]
EOF
  done
else
  echo "No rogue namespaces created"
fi

# port-forward
kubectl -n scan port-forward svc/scan-backend 8080:80 &
kubectl -n scan port-forward svc/scan-web 8081:80 &
