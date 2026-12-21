# Nexis AI Readiness Scan

See a public website's AI readiness score and UTC scan time in the GitHub Actions job summary. A score describes what Nexis could measure. It cannot predict search rankings or AI citations.

## After a successful production deployment

Add this job under `jobs` in your existing workflow. Replace `deploy` with your production job ID and `example.com` with a public hostname you are authorized to check. The placeholder is deliberately rejected. Keep the hostname fixed. Only use a deploy job that finishes once the site is live.

```yaml
  readiness:
    needs: deploy
    if: success() && github.event_name == 'push' && github.ref == 'refs/heads/main'
    permissions: {}
    runs-on: ubuntu-latest
    timeout-minutes: 3
    continue-on-error: true
    steps:
      - uses: Nexis-ai-tech/nexis-scan-action@88741416c5d21c335caf5030e840c09cced345ed
        with:
          domain: example.com
```

This example runs after successful main-branch push deployments. It skips pull requests and manual deployments. The job is advisory. A low score or service outage does not block deployment. Remove the job to stop checks.

## Try it manually

Save as `.github/workflows/readiness.yml` on your default branch, replace the placeholder, then choose **Actions → Check AI readiness → Run workflow**.

```yaml
name: Check AI readiness
on: workflow_dispatch
permissions: {}
jobs:
  readiness:
    permissions: {}
    runs-on: ubuntu-latest
    timeout-minutes: 3
    continue-on-error: true
    steps:
      - uses: Nexis-ai-tech/nexis-scan-action@88741416c5d21c335caf5030e840c09cced345ed
        with:
          domain: example.com
```

## Reading the result

Give the step an `id: scan` to read `steps.scan.outputs.status`. Only use the other outputs when status is `done`.

| Output | Meaning |
| --- | --- |
| status | done, invalid hostname, blocked by site, limited by quota, pending at timeout, or unavailable (values are `done`, `invalid`, `blocked`, `limited`, `pending`, `unavailable`) |
| score | 0–100. An absent score means no measurement. |
| scanned_at | ISO timestamp in UTC. Compare it with the deployment time. |
| cached | true if Nexis marked the response cached. Results may be reused for 24 hours. Even a shared job may predate a change. |

## Privacy and cost

- No checkout, npm install, account, secret or GitHub token input needed. The examples pin the action to a full commit and grant no repository permissions. The runtime uses Node 24 built-ins.
- The POST body contains only the hostname. Nexis receives normal network metadata and the user agent `NexisScanAction/1.0`. Status requests include the job ID. No repository files or workflow context are sent. The hostname and result appear in the run. Never use a private hostname, preview URL or user-supplied expression.
- One POST, at most 12 status requests, at least five seconds apart. No automatic retry on rate limits. No background schedule. [Free API limits](https://agents.nexis-ai.tech/v1) apply.
- Standard GitHub-hosted runners are free for public repositories. Private repositories may incur charges beyond included minutes. [GitHub billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
- Run `node --test test.cjs` offline. The manual self-check in this repository targets only the Nexis public site.

Nexis AI permits use of this action in GitHub Actions workflows at no charge.

## Compare releases locally on the runner

Give the scan step an `id: scan`. Keep its `steps.scan.outputs.baseline` JSON in your own project records. For the next deployment pass the prior JSON as `baseline` and the UTC release completion time as `deployed_at`. For example, configure these inputs under `with` using a repository variable and a trusted deploy job output.

```yaml
          domain: example.com
          baseline: ${{ vars.NEXIS_BASELINE }}
          deployed_at: ${{ needs.deploy.outputs.completed_at }}
```

Only the hostname goes to Nexis. An empty deployment time allows a historical comparison only. A release comparison requires an earlier baseline, the same domain and scoring version, and a fresh scan after deployment. Read `comparison` first. Only `compared` produces a numeric `delta`. A missing score or rubric leaves the comparison unavailable. A cache hit cannot verify deployment. Wait for cache expiry before another run. No history is uploaded or written to the repository by this action.

## Manual client review

Copy [the manual example](examples/manual-launch.yml) into .github/workflows/ only after approval. Replace the rejected example.com placeholder with a fixed, public hostname you may disclose in the job summary. Use a trusted branch and check your runner allowance first. The example needs no checkout, secrets, write permissions or schedule. Launch it manually. Check the result time against your release before reporting a change. To review the steps, use the [developer guide](https://nexis-ai.tech/developers) to prepare your checklist without running a job.
