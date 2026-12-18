# CineCraft Pro Privacy Policy (DRAFT — requires legal review before publication)

_Effective date: [set at release]. Contact: [set a real support email]._

**Summary.** CineCraft Pro works on your device. It has no accounts, no ads, no analytics and no cloud service. Its one use of the internet is downloading speech models for captions and voiceover, and only when you ask for one.

## Data the app handles
| Data | Why | Where it stays |
|---|---|---|
| Camera video and microphone audio | To record and edit your videos | App-private storage on your device |
| Videos you import from your library | To edit and export them | Selected via the system picker; copied into app-private storage |
| Projects, subtitles, settings | To save your work | On your device only |
| Device motion (CoreMotion / rotation sensor) | Horizon level indicator | Used live, not stored |

## What we do not do
We do not upload your media, collect personal information, track you, show ads, or include analytics or crash-reporting SDKs.

## Speech model downloads
The Android build requests the INTERNET permission for one feature: in the full editor you can download a speech model (for automatic captions or for reading text aloud). The app then fetches the model files from Hugging Face (huggingface.co) and stores them on your device. Nothing is downloaded unless you start the download, and nothing of yours is sent: the request names only the model file. Hugging Face, like any web server, sees your IP address when the download is made. Transcription and speech run on the device. You can delete a downloaded model in the editor.

## Permissions
Camera and microphone are requested only to record. You can deny them; the editor still works on imported media.

## Retention and deletion
Everything is stored in the app's private storage. Deleting a project removes its data; uninstalling the app removes everything. Android automatic backup is disabled so project data is not copied to cloud backups.

## Exported files
Exports are files you create. What you do with them (sharing, uploading) is outside the app.

## Changes
If a future version adds any other network feature it will be opt-in and this policy updated first.
