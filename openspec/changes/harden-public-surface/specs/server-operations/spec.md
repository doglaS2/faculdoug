## ADDED Requirements

### Requirement: VM Hardening Guide

The configuration guide SHALL include, inside the VPS section and before the automatic update section, a VM hardening section that applies both to a VM published through `tailscale serve` and to a VM with its own public address. It SHALL tell the operator to confirm key-based SSH login in a second session before disabling password and root login, to allow SSH in `ufw` before enabling it, to keep unattended security upgrades enabled, to publish the app only over HTTPS without `tailscale funnel` or open ports 80 and 4317, and to keep a copy of the master key outside the VM. Each step SHALL give a verification command with its literal expected result, and each step that can cut SSH access SHALL give a literal rollback command. The HTTPS check SHALL read the public origin from `/etc/faculdoug/env` instead of a fixed host.

#### Scenario: Guide lists the hardening steps

- **WHEN** the operator opens the VPS section of `docs/guia-de-configuracao.md`
- **THEN** a `### Proteger a VM` section appears before `### Atualização automática`
- **AND** it contains `PasswordAuthentication no`, `PermitRootLogin no`, `sudo ufw allow OpenSSH` before `sudo ufw enable`, the unattended-upgrades check, the HTTPS-only rule and the master key copy rule

#### Scenario: Risky steps have a rollback

- **WHEN** the operator follows the SSH and firewall steps
- **THEN** each one tells to confirm `chave-ok` from a second session
- **AND** gives the literal command that undoes it from the session kept open

#### Scenario: HTTPS check uses the configured origin

- **WHEN** the operator checks HSTS
- **THEN** the command reads `FACULDOUG_PUBLIC_ORIGIN` from `/etc/faculdoug/env`
- **AND** the expected output is `strict-transport-security: max-age=31536000`
