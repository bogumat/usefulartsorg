# Workshop saves

Work stays in the current browser tab. Closing the tab normally ends the session.
Reset everything clears the selected machine's snapshot. Upload retention and
undo depth still depend on the model. The mill reloads its USB examples, the
laser restores its selected file, and the printer omits locally sliced plans.

Keep the original storage key for compatibility. The shared envelope has a
`schema` independent of each model's own version. Unwrapped snapshots remain
readable. Models should serialise repeated data once, as the D1 does for completed
passes shared between a sheet and its cutouts. Test existing snapshots as well
as new round trips when changing a format.

Changes are checkpointed when motion settles and again on leaving the workshop.
If a snapshot exceeds the tab's storage quota, the browser writes the data to
IndexedDB and keeps a per-tab reference. Large writes are asynchronous. Allow
the machine to come to rest before closing or reloading. Subsequent large writes
sweep abandoned records older than seven days. No data is sent to the server.

If both stores fail, the Run panel shows a warning and a retry button. While
the document stays open the workshop keeps that snapshot in memory, including
during catalogue navigation. Reloading can lose unsaved changes. If a saved
record cannot be read the workshop offers retry or explicit discard.
