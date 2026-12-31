# Mailpit: a test inbox for email

[Mailpit](https://mailpit.axllent.org) receives the email that your app sends during development and shows it on a web page. It sends nothing to a real address. It is an optional service of the dev container, and it is **off by default**, because the template sends no email.

## Turn it on

1. In [`.devcontainer/.env`](../.devcontainer/.env), add `mailpit` to the list: `COMPOSE_PROFILES=postgres,mailpit`. Without PostgreSQL, it is `COMPOSE_PROFILES=mailpit`.
2. [Recreate the stack](../AGENTS.md#when-a-host-port-is-already-in-use). A change does not reach a stack that already runs.

To turn it off, remove `mailpit` from the list and recreate the stack. As with `PORT_BLOCK`, a `COMPOSE_PROFILES` in your shell wins over the file.

| Thing                                | Value                                                     |
| ------------------------------------ | --------------------------------------------------------- |
| Web page and API, from your machine  | <http://localhost:20013> (bound to loopback only)         |
| Web page and API, inside the stack   | `http://mailpit:8025`                                     |
| SMTP (the protocol that sends email) | `mailpit:1025`, only inside the stack, not published      |
| User, password, TLS                  | none                                                      |
| Data                                 | temporary: the messages are gone when the container stops |

The dashboard always shows the Mailpit tile. While the profile is off, the tile says which profile it needs, its status is a red 500 (as for the web app before `pnpm dev`), and its link does not open. To remove it, delete `mailpit:8025` from `forwardPorts` and `portsAttributes`, delete `Mailpit SMTP` from `services.extra.yaml`, and run `pnpm dashboard:sync`.

## Connect an app

The template has no email code. When you add some, give your email library these settings:

- host `mailpit`, port `1025`
- no user and no password
- no TLS (in some libraries, `secure: false`)

**Read the settings from environment variables**, so that production uses its real mail server. Put the local values in `.env.local`, not in the code. The app must run inside the dev container: from your machine, port 1025 is not reachable.

A service that you call with its own HTTP API, not with SMTP, does not reach Mailpit. Use the SMTP option of that service, or replace the call in development.

## Use it in a test

Send the message, then read it from the [API](https://mailpit.axllent.org/docs/api-v1/):

```bash
curl -s http://mailpit:8025/api/v1/messages
```

[`stack-check.sh`](../.devcontainer/scripts/stack-check.sh) does this when the profile is on: it sends a message with a new subject and looks for that subject in the API.

## Update it

Dependabot does not read `.devcontainer/.env`, so you update the version by hand, as for the other services:

1. Read the [release notes](https://github.com/axllent/mailpit/releases).
2. Run `docker buildx imagetools inspect axllent/mailpit:<tag>`.
3. Change `MAILPIT_IMAGE_TAG` and `MAILPIT_IMAGE_DIGEST` together.
