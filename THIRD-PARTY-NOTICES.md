# Additional bundled dependency

This security update bundles DOMPurify 3.5.0, maintained by Cure53 and contributors: <https://github.com/cure53/DOMPurify>.

DOMPurify is available under Apache-2.0 OR MPL-2.0. Its unmodified [license text](third-party/DOMPurify-LICENSE) is included, and the generated browser bundle preserves its license notice. The package version and integrity are pinned in [package-lock.json](package-lock.json).

Qbix integration calls the host's existing Qbix classes. The optional test-reference downloader obtains unmodified Qbix sources and their license from the commit recorded in [security/policy.json](security/policy.json); those downloaded files are test dependencies rather than part of the editor runtime.
