# Squadcaster

Squadcaster is a static browser meeting app. It uses a locally saved guest profile and PeerJS/WebRTC for meeting connections; there are no account credentials or API keys to configure.

## Use or publish

Open the page locally for general UI testing, or publish `index.html`, `style.css`, and `renderer.js` to GitHub Pages for an HTTPS link and screen sharing. GitHub Pages URLs have this form:

```text
https://your-name.github.io/repository-name/
```

Each visitor chooses a display name and optional profile photo on the welcome screen. People requesting to join appear in the host's **People** panel. The host must choose **Admit** before that participant's media call starts; **Decline** rejects the request. Guests can preview their profile and change their microphone or camera while waiting.

The active speaker's profile photo gets a green outline that clears shortly after they stop speaking.

Meetings also include session chat, a shared whiteboard that can be used to annotate shared screens, and emoji reactions shown beside a participant's name for five seconds. The host can rename participants and erase anyone's board marks; participants can erase their own. While someone shares a screen, the shared content takes the main stage and participant cameras move to a strip on the left.

## Important limits

Guest profiles are stored in that browser and are **not real accounts**—anyone can choose any display name. Rooms use PeerJS's public signaling service and the host's browser tab must stay open. Admission is enforced by the host app's peer-to-peer flow, not by a trusted server; don't use this as a high-security or confidential meeting system.

Use the deployed HTTPS URL (or `http://localhost`) in Chrome or Edge for screen sharing. A local `file:///` preview may not support screen capture.
