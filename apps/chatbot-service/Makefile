PY ?= .venv/bin/python

.PHONY: build test lint run

build:
	docker build -t healthweb-chatbot:local .

test:
	MOCK_LLM=true MOCK_APIS=true SESSION_STORE=memory $(PY) -m pytest

lint:
	$(PY) -m ruff check app tests

run:
	$(PY) -m uvicorn app.main:app --host 127.0.0.1 --port 8080
