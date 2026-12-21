# Reviewing a pull request

Every successful build offers a **site-preview** ZIP in the **Test and
publish Useful Arts** run. Extract it, then serve the extracted folder with
`python3 -m http.server 8000 --bind 127.0.0.1`. Open
[the local workshop](http://127.0.0.1:8000/). Use an isolated browser profile
for unfamiliar changes. Downloadable builds remain available for seven days.

## Optional Cloudflare previews

The [preview workflow](../.github/workflows/previews.yml) starts disabled.
After setup, find the clickable link in **Actions → Cloudflare PR preview →
Summary**. The revision link stays on that build. The `pr-<number>` alias
follows the latest successful preview. There are no automated PR comments.
GitHub Pages continues publishing usefularts.org from main.

Only successful PR runs from a branch of this repository targeting main
qualify. The workflow checks the PR is open and the commit still current.
Forks, failed checks and ambiguous PR associations use the downloadable
build only. A preview failure does not block the main deployment.

## Maintainer setup

1. Create a dedicated [Direct Upload project](https://developers.cloudflare.com/pages/get-started/direct-upload/)
   in a Cloudflare account reserved for previews. Set its production branch
   to `main` and leave custom domains, Functions, secrets and bindings unset.
   For example, after signing in to the intended account, run
   `npx wrangler@4.176.2 pages project create usefularts-previews --production-branch main`.
2. [Preview URLs are public by default](https://developers.cloudflare.com/pages/configuration/preview-deployments/).
   Enable Cloudflare Access before the first upload if previews should be
   private. Closing a PR does not delete its deployments.
3. In GitHub, create the **cloudflare-previews** environment. Restrict its
   deployments to the `main` branch and add a required reviewer if desired.
   Store `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as environment
   secrets. Limit the [token](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
   to the preview account with **Cloudflare Pages → Edit**.
4. In **Settings → Secrets and variables → Actions → Variables**, set
   `CLOUDFLARE_PREVIEW_PROJECT` to the project name and finally set
   `CLOUDFLARE_PREVIEWS` to `true`. Remove that switch to pause future uploads.
5. After the workflow reaches main, open a same-repository PR. Check the
   summary link, open a machine and refresh its page. Compare the PR number
   and commit with the expected revision.

## Trust boundary

GitHub's [workflow_run](https://docs.github.com/en/actions/reference/security/secure-use)
uses the default branch workflow. It checks out only the trusted
[staging helper](../tools/validation/preview.py), downloads the matching
run's ZIP with digest checking and treats files as data. The preview job
never runs the PR's scripts or installs its dependencies.

The helper copies static site files byte for byte, omitting `CNAME` and
`.nojekyll`. It rejects links, unexpected paths, server-side scripts,
redirect rules and headers. For a new asset type update the allowlist and run
`python3 -B -m unittest discover -s tests -p preview_test.py`.
Browser JavaScript still runs when reviewers open a preview. Keep personal
files and production credentials out of preview sessions.
