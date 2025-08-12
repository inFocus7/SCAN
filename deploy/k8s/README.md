# Quick in-cluster smoke test

This is a minimal set of manifests to verify the images deploy and Pods become Ready.

Prereqs:
- Container images pushed and accessible (update image refs in manifests)
- A NATS and Postgres instance reachable from the cluster
- Secrets created for `nats-creds` and `pg-dsn` (see `secrets.example.yaml`)

Apply:
```sh
kubectl apply -f deploy/k8s/namespace.yaml
kubectl apply -f deploy/k8s/nats.yaml
kubectl apply -f deploy/k8s/postgres.yaml
kubectl apply -f deploy/k8s/secrets.example.yaml   # or your own secrets
kubectl apply -f deploy/k8s/backend.yaml
kubectl apply -f deploy/k8s/web.yaml
kubectl apply -f deploy/k8s/controller.yaml
```

Verify:
```sh
kubectl -n scan get pods
kubectl -n scan get svc
```

Port-forward to test:
```sh
kubectl -n scan port-forward svc/scan-backend 8080:80
# Open another terminal for the web (if not behind ingress)
kubectl -n scan port-forward svc/scan-web 8081:80
# Optional: NATS monitoring
kubectl -n scan port-forward svc/nats 8222:8222
```

Then open:
- Backend health: `http://localhost:8080/healthz`
- Web (static): `http://localhost:8081`

Note: This does not provision NATS/PG in-cluster; use your existing services or install via your preferred operators/charts.
Now includes simple in-cluster NATS and Postgres for development/testing only.
