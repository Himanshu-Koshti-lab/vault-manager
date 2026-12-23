# vault-agent: an init container that reads a pod's secrets from Vault Manager (docs/kubernetes-access.md).
#   docker build -t vault-agent:1.0.0 agent/      (or: make agent-image)
FROM python:3.14-alpine
WORKDIR /agent
COPY agent.py .
USER 10001:10001
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
ENTRYPOINT ["python", "-I", "agent.py"]
