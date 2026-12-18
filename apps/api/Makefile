# Usage: make <build|test|lint> SERVICE=shared|auth-api|member-api|provider-api

PROJECT_shared := Shared
PROJECT_auth-api := Auth.Api
PROJECT_member-api := Member.Api
PROJECT_provider-api := Provider.Api

PROJECT := $(PROJECT_$(SERVICE))
ifeq ($(PROJECT),)
$(error SERVICE must be one of: shared auth-api member-api provider-api)
endif

SRC := src/$(PROJECT)/$(PROJECT).csproj
TESTS := tests/$(PROJECT).Tests/$(PROJECT).Tests.csproj

.PHONY: build test lint

build:
	dotnet build $(SRC)

test:
	dotnet test $(TESTS)

lint:
	dotnet format $(SRC) --verify-no-changes
