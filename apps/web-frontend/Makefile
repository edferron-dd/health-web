# Targets for the web-frontend component. Run from this directory or via `make -C apps/web-frontend <target>`.
.PHONY: install build test lint dev mock

install: package-lock.json
	npm ci

node_modules: package-lock.json
	npm ci
	@touch node_modules

build: node_modules
	npm run build

test: node_modules
	npm test

lint: node_modules
	npm run lint

dev: node_modules
	npm run dev

mock: node_modules
	npm run mock
