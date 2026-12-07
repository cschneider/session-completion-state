---
name: completion-overview
description: Open the Completion overview in Copilot Desktop. Use when asked to "open the completion overview" or "show all completion records". For maintaining this session's completion record, use completion-criteria instead.
---

# Completion overview

Call `open_canvas` with `canvasId: "completion-overview"`, `instanceId: "completion-overview"`,
and `input: {}`. On success, stop. Do not read or update completion records, take session
actions, or call any other tools.

If the tool or canvas is unavailable, say: “The Completion overview canvas is unavailable here; in OpenChamber, open Completion overview under Extension pages.”
