// Single source of the app version: YY.RELEASE.WEB.LOCAL
//   YY      = deploy year (2026 -> 26)
//   RELEASE = public release number (0 until the public launch)
//   WEB     = bumped on every push / web (Cloud Run) upload
//   LOCAL   = bumped on every local update before a push; dropped when pushing (26.0.1.5 -> push -> 26.0.2)
// The server reads this file for /health, and PatchNote.md headings use the same number.
window.SCI_VERSION = "26.0.4.36";
