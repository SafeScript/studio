# v1.1 – Boldly Go

This final Studio overlay combines the hardened editor, intelligent three-device website import, and the supplied Safe Server storage/context/snapshot adapter. The ZIP contains built entry points and updated source, tests and integration documentation. It preserves the SafeScript submodule and Git configuration.

Use `v1.1` for the Git tag name and `v1.1 – Boldly Go` for the annotated tag message. Apply the final overlay, run the checks, review and commit the changes on your existing `main`, then create/push the tag on that commit. No new branch is needed.

```sh
cd /projects/safescript/studio
npm ci
npm run build
npm run test:build
npm run test:import
npm run test:server-adapter
git diff --check
git status --short
# Review the files before staging your release.
git add -A
git commit -m "v1.1 – Boldly Go"
git push origin main
git tag -a v1.1 -m "v1.1 – Boldly Go"
git push origin refs/tags/v1.1
```

The tag points to the committed Studio tree, including its exact SafeScript submodule pin. If `v1.1` already exists, inspect it rather than force-moving a published tag.

The current Safe Server adapter is static-only. Native/custom tools and executable browser behavior require the additional integration work described in the attached Server handoff. The three-device importer retains its full standalone project/export workflow. This release does not automatically deploy or repin the separate Safe Server repository.
