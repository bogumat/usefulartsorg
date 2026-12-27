# Maintaining the workshop

## Review ownership

[CODEOWNERS](../.github/CODEOWNERS) routes shared changes and new machines
to the project maintainer. When a contributor agrees to maintain a machine
and has write access, replace the owner on that machine's line. Keep an
owner for shared controls, the engine and publication. A PR touching shared
and local files should describe its effects on all relevant machines.

For geometry changes compare the still and the first frame, moving pivots
and clearances with a named source. For control changes test mouse, keyboard
and paused states. For simulation changes compare a reference operation
before and after the change. Review attribution and asset permissions
separately from the source-code licence.

## Merge and publish

Use a branch and open a pull request against main. The **Workshop checks**
status aggregates the build, types, tests, gallery, Firefox and every
discovered operation and file suite. It runs even if an upstream job fails.
The main branch rule requires this check from GitHub Actions on the current
base. Keep the job name stable when changing the matrix. The separate
collaborator review rule requires code owner approval.

For a direct release, the repository owner can push a candidate based on
current main to `release/<name>`. Wait for **Workshop checks** on that push
and fast-forward main to the exact tested commit. If main has advanced,
integrate it and check the new candidate first. A manual workflow run
doesn't satisfy the [required check](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
Only main publishes to GitHub Pages.

The build produces an immutable site archive for [preview](previews.md).
The production deployment publishes the same tested files from main. Leave
the Pages source set to GitHub Actions. A failed run leaves the preceding
deployment online. To roll back a published change, revert its commit on
a branch and merge the revert after the checks pass.

To reproduce the branch rule in another repository, add a branch ruleset
targeting main. Require status checks, select **Workshop checks** from
GitHub Actions, enable up-to-date branches, then activate the rule. The
workflow must run successfully once before selecting the check.
