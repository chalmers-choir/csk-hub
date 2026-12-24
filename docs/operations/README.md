# Operations guides

How to configure, deploy and look after Hub. The servers, secrets, shared PostgreSQL and deployment
process belong to [csk-infra](https://github.com/chalmers-choir/csk-infra/blob/main/docs/README.md).

| I want to | Guide |
| --- | --- |
| Release a new version | [Releasing](deployment.md#releasing) |
| Preview a PR on a real deployment | [Shared dev](deployment.md#preview-a-pr-on-shared-dev) |
| Run the release images on my machine | [The local stack](deployment.md#run-the-local-stack) |
| Set a variable, or turn on email, push or live updates | [Configuration](configuration.md) |
| Check or run migrations | [Database operations](database.md#check-and-apply-migrations) |
| Create the first Admin, or let one back in | [Admin accounts](database.md#admin-accounts) |
| Create the Choirs, Sections and Groups in an empty database | [Organisation structure](database.md#create-the-organisation-structure) |
| Fill in a member's history from old protocols, with an AI assistant | [Member history](member-history.md) |
| Run a command in a deployed container | [In a deployment](database.md#in-a-deployment) |
| Investigate missing live updates or notifications | [Monitoring delivery](../architecture/realtime.md#monitoring) |
| Roll back, or deploy without GitHub Actions | csk-infra's [releases](https://github.com/chalmers-choir/csk-infra/blob/main/docs/releases.md) and [emergency](https://github.com/chalmers-choir/csk-infra/blob/main/docs/emergency.md) guides |
