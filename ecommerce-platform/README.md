# 🛒 E-Commerce Microservices Platform

A production-like microservices project for learning DevOps end-to-end.
Covers: **Docker → Terraform → Kubernetes → Helm → ArgoCD → CI/CD**

---

## Architecture

```
GitHub (source of truth)
    │
    ├── Push to main
    ▼
GitHub Actions CI/CD
    ├── Run tests
    ├── Build Docker image
    ├── Push to AWS ECR
    └── Update Helm values.yaml (image tag)
              │
              ▼ (Git change detected)
           ArgoCD
              └── Auto-sync Helm chart to EKS cluster
                        │
                        ▼
                   EKS Cluster
                   ├── user-service    (Node.js :3001)
                   ├── product-service (Python  :3002)
                   ├── order-service   (Node.js :3003)
                   └── Nginx Ingress
```

---

## Services

| Service | Language | Port | Description |
|---|---|---|---|
| user-service | Node.js / Express | 3001 | Register, login, JWT auth |
| product-service | Python / FastAPI | 3002 | Product catalog, stock |
| order-service | Node.js / Express | 3003 | Create & manage orders |

---

## API Reference

### User Service
```
POST /api/users/register   { name, email, password }
POST /api/users/login      { email, password }
GET  /api/users/:id
POST /api/users/verify     { token }        ← called by order-service
GET  /health
```

### Product Service
```
GET    /api/products                         ?category=&limit=&offset=
GET    /api/products/:id
POST   /api/products        { name, description, price, stock, category }
PATCH  /api/products/:id/stock  ?quantity=   ← called by order-service
GET    /health
```

### Order Service (requires Bearer token)
```
POST /api/orders      { items: [{ productId, quantity }] }
GET  /api/orders
GET  /api/orders/:id
GET  /health
```

---

## Local Development

### Prerequisites
- Docker & Docker Compose
- Node.js 20+
- Python 3.11+

### Run everything locally
```bash
# Clone the repo
git clone https://github.com/<your-username>/ecommerce-platform.git
cd ecommerce-platform

# Start all services + databases
docker-compose up --build

# Verify all services are healthy
curl http://localhost:3001/health
curl http://localhost:3002/health
curl http://localhost:3003/health
```

### Test the full flow manually
```bash
# 1. Register a user
curl -X POST http://localhost:3001/api/users/register \
  -H "Content-Type: application/json" \
  -d '{"name":"John Doe","email":"john@example.com","password":"password123"}'

# 2. Login and get token
TOKEN=$(curl -s -X POST http://localhost:3001/api/users/login \
  -H "Content-Type: application/json" \
  -d '{"email":"john@example.com","password":"password123"}' | jq -r '.token')

# 3. List products
curl http://localhost:3002/api/products

# 4. Place an order (uses product IDs from step 3)
curl -X POST http://localhost:3003/api/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"items":[{"productId":1,"quantity":2}]}'
```

### Run tests per service
```bash
# User service
cd services/user-service && npm test

# Product service
cd services/product-service && python -m pytest src/ -v

# Order service
cd services/order-service && npm test
```

---

## CI/CD Setup (GitHub Actions → ECR)

### 1. Create ECR repositories in AWS
```bash
aws ecr create-repository --repository-name ecommerce/user-service    --region us-east-1
aws ecr create-repository --repository-name ecommerce/product-service  --region us-east-1
aws ecr create-repository --repository-name ecommerce/order-service    --region us-east-1
```

### 2. Create IAM user for CI with minimal permissions
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "ecr:GetAuthorizationToken",
        "ecr:BatchCheckLayerAvailability",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchGetImage",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage"
      ],
      "Resource": "*"
    }
  ]
}
```

### 3. Add GitHub Secrets
Go to your GitHub repo → Settings → Secrets and variables → Actions

```
AWS_ACCESS_KEY_ID       → your IAM user access key
AWS_SECRET_ACCESS_KEY   → your IAM user secret key
```

### 4. Pipeline triggers automatically
Any push to `main` that touches a service folder triggers that service's pipeline:
- Runs tests
- Builds Docker image
- Tags with short git SHA (e.g. `a1b2c3d4`)
- Pushes to ECR
- Updates `helm/<service>/values.yaml` with new tag
- ArgoCD detects the change and deploys to EKS

---

## Week-by-Week Learning Path

| Week | Focus | Goal |
|---|---|---|
| 1 | Docker + AWS | All services running locally, first image pushed to ECR |
| 2 | Terraform + K8s | EKS cluster provisioned, services deployed with kubectl |
| 3 | Helm + ArgoCD + CI/CD | Full GitOps pipeline working end-to-end |
| 4 | Monitoring + Break things | Prometheus/Grafana, practice failure recovery |

---

## Next Steps (coming in later weeks)

```
infra/           ← Terraform for VPC, EKS, ECR, RDS
helm/            ← Helm charts for each service
argocd/          ← ArgoCD Application manifests
monitoring/      ← Prometheus + Grafana dashboards
```

---

## Cost Saving Tips
- Run `terraform destroy` every night, `terraform apply` in the morning
- Use `kind` or `minikube` locally for weeks 1-2, only EKS in week 3+
- EKS + 2x t3.medium nodes costs ~$5-8/day
