# 00 - Overview

## Purpose
A web app that simulates a health-plan member portal (modeled on myuhc) for demos and an observability showcase. Everything is synthetic and clearly labeled as a demo.

## Users
- **Anonymous visitors:** can search for providers (medical, dentist, vision, pharmacy) and register.
- **Registered members:** can log in, view their Member ID card, browse and enroll in wellness programs, and use the AI assistant.

## Features
1. **Registration and login** (demo-grade auth, see contracts).
2. **Find a provider:** four searches (Doctors/Medical, Dentist, Vision, Pharmacy) by ZIP, radius, name, specialty.
3. **Member ID card:** front and back view, printable.
4. **Wellness programs:** browse, enroll, unenroll.
5. **AI chat assistant:** floating widget after login, powered by Anthropic via a Python service with tool use against the member and provider APIs.

## Non-goals
Real claims, eligibility, payments, PHI, HIPAA compliance, email verification, password reset, MFA.

## Branding
Datadog theme colors and logo. See `05-design-system.md`. Footer must state: "Demo application. Synthetic data only."

## Success criteria
- A user can register, log in, view the ID card, find a dentist near 55374, enroll in a wellness program, and ask the chatbot "find a pharmacy near me" end to end.
- Every request is traceable from browser (RUM) through APIs to Azure SQL in Datadog.
- Seeded demo login works: `demo.member@example.com` / `Demo1234!`.
