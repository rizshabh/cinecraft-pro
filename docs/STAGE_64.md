# Stage 64 — GPU lifecycle
Android releases EGL/GLES resources on memory trim/low-memory and explicit release. iOS exposes explicit Metal cache/pipeline release. JS lifecycle owner must call the helper.
