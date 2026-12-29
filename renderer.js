const appShell = document.getElementById('app-shell');
const profileScreen = document.getElementById('profile-screen');
const profileForm = document.getElementById('profile-form');
const profileNameInput = document.getElementById('entry-name');
const entryPhotoInput = document.getElementById('entry-photo');
const changeProfileButton = document.getElementById('change-profile');
const roomInput = document.getElementById('room-id');
const createButton = document.getElementById('create-room');
const joinButton = document.getElementById('join-room');
const copyButton = document.getElementById('copy-room');
const micButton = document.getElementById('toggle-mic');
const cameraButton = document.getElementById('toggle-camera');
const shareButton = document.getElementById('share-screen');
const leaveButton = document.getElementById('leave-call');
const videoGrid = document.getElementById('video-grid');
const cameraStrip = document.getElementById('camera-strip');
const shareStage = document.getElementById('share-stage');
const welcomeCard = document.getElementById('welcome');
const statusText = document.getElementById('status-text');
const statusDot = document.getElementById('status-dot');
const headerStatus = document.getElementById('header-status');
const meetingDuration = document.getElementById('meeting-duration');
const startMeetingButton = document.getElementById('start-meeting');
const participantCount = document.getElementById('participant-count');
const toast = document.getElementById('toast');
const prejoinDialog = document.getElementById('prejoin-dialog');
const prejoinForm = document.getElementById('prejoin-form');
const displayNameInput = document.getElementById('display-name');
const profilePhotoInput = document.getElementById('profile-photo');
const participantPanel = document.getElementById('participants-panel');
const participantList = document.getElementById('participant-list');
const pendingList = document.getElementById('pending-list');
const waitingSection = document.getElementById('waiting-section');
const chatPanel = document.getElementById('chat-panel');
const chatMessages = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const boardPanel = document.getElementById('board-panel');
const boardCanvas = document.getElementById('board-canvas');
const boardColorInput = document.getElementById('board-color');
const reactionPicker = document.getElementById('reaction-picker');
const approvalBanner = document.getElementById('approval-banner');
const approvalTitle = document.getElementById('approval-title');
const approvalCopy = document.getElementById('approval-copy');

const calls = new Map();
const dataConnections = new Map();
const pendingRequests = new Map();
const participantIds = new Set();
const participantProfiles = new Map();
const participantVideoStates = new Map();
const participantScreenStates = new Map();
const reactionTimers = new Map();
const reactionCooldowns = new Map();
const boardItems = new Map();
const chatHistory = [];
const REACTION_EMOJIS = ['👍', '👏', '😂', '❤️', '🎉', '😮'];
const MAX_CHAT_HISTORY = 80;
const MAX_BOARD_ITEMS = 120;
const MAX_BOARD_POINTS = 200;
const speakingMonitors = new Map();
let peer = null;
let localStream = null;
let cameraTrack = null;
let screenTrack = null;
let placeholderVideoTrack = null;
let speakingAudioContext = null;
let speakingMonitorWarningShown = false;
let isHost = false;
let hasMeetingAccess = false;
let hostPeerId = null;
let joining = false;
let sharingScreenPending = false;
let toastTimer = null;
let meetingClockTimer = null;
let meetingStartedAt = 0;
let meetingIntent = 'join';
let boardTool = 'pen';
let activeBoardStroke = null;
let localProfile = {
  name: localStorage.getItem('squadcaster-name') || 'Guest',
  avatar: localStorage.getItem('squadcaster-avatar') || ''
};
let selectedAvatar = localProfile.avatar;
profileNameInput.value = localProfile.name === 'Guest' ? '' : localProfile.name;

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('visible');
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 3600);
}

function setStatus(message, state = '') {
  statusText.textContent = message;
  statusDot.className = `status-dot${state ? ` ${state}` : ''}`;
  headerStatus.textContent = message === 'Not in a call' ? 'Ready when you are' : message;
}

function setBusy(value) {
  joining = value;
  createButton.disabled = value || Boolean(peer);
  joinButton.disabled = value || Boolean(peer);
  roomInput.disabled = value || Boolean(peer);
  const activeButton = meetingIntent === 'create' ? createButton : joinButton;
  activeButton.classList.toggle('is-loading', value);
  activeButton.setAttribute('aria-busy', String(value));
  if (value) setStatus('Connecting...', 'waiting');
}

function clearLoading() {
  for (const button of [createButton, joinButton]) {
    button.classList.remove('is-loading');
    button.setAttribute('aria-busy', 'false');
  }
  startMeetingButton.classList.remove('is-loading');
  startMeetingButton.disabled = false;
}

function startMeetingClock() {
  window.clearInterval(meetingClockTimer);
  meetingStartedAt = Date.now();
  const update = () => {
    const elapsed = Math.floor((Date.now() - meetingStartedAt) / 1000);
    const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const seconds = String(elapsed % 60).padStart(2, '0');
    meetingDuration.textContent = `${minutes}:${seconds}`;
  };
  update();
  meetingClockTimer = window.setInterval(update, 1000);
}

function stopMeetingClock() {
  window.clearInterval(meetingClockTimer);
  meetingClockTimer = null;
  meetingStartedAt = 0;
  meetingDuration.textContent = '00:00';
}

function setShareLoading(value) {
  sharingScreenPending = value;
  shareButton.classList.toggle('is-loading', value);
  shareButton.setAttribute('aria-busy', String(value));
  shareButton.disabled = value || !peer || !localStream;
}

function updateParticipantCount() {
  const count = peer ? 1 + participantIds.size : 0;
  participantCount.textContent = String(count);
  document.getElementById('participant-count-label').textContent = count === 1 ? 'person' : 'people';
  document.getElementById('panel-count').textContent = `${count} ${count === 1 ? 'person' : 'people'}`;
  renderParticipantList();
  renderPendingRequests();
}

function updateControls(active) {
  micButton.disabled = !active;
  cameraButton.disabled = !active;
  shareButton.disabled = !active || !hasMeetingAccess || sharingScreenPending;
  document.getElementById('open-chat').disabled = !active || !hasMeetingAccess;
  document.getElementById('open-board').disabled = !active || !hasMeetingAccess;
  document.getElementById('open-reactions').disabled = !active || !hasMeetingAccess;
  document.getElementById('show-participants').disabled = !active || !hasMeetingAccess;
  document.getElementById('participant-count-button').disabled = !active || !hasMeetingAccess;
  document.getElementById('clear-board').hidden = !active || !isHost;
  leaveButton.disabled = !active;
  copyButton.disabled = !active || !roomInput.value.trim();
  if (!active) {
    chatPanel.hidden = true;
    boardPanel.hidden = true;
    reactionPicker.hidden = true;
    micButton.classList.remove('is-off');
    cameraButton.classList.remove('is-off');
    shareButton.classList.remove('is-off');
    document.getElementById('mic-label').textContent = 'Mute';
    document.getElementById('camera-label').textContent = 'Stop video';
    document.getElementById('share-label').textContent = 'Share screen';
    shareButton.classList.remove('is-loading');
    shareButton.setAttribute('aria-busy', 'false');
  } else {
    const micEnabled = localStream.getAudioTracks().some((track) => track.enabled);
    document.getElementById('mic-label').textContent = micEnabled ? 'Mute' : 'Unmute';
    micButton.classList.toggle('is-off', !micEnabled);
    const cameraEnabled = Boolean(cameraTrack && cameraTrack.enabled);
    document.getElementById('camera-label').textContent = cameraEnabled ? 'Stop video' : 'Start video';
    cameraButton.classList.toggle('is-off', !cameraEnabled);
  }
}

function stopSpeakingMonitor(peerId) {
  const monitor = speakingMonitors.get(peerId);
  if (!monitor) return;
  cancelAnimationFrame(monitor.frameId);
  monitor.source.disconnect();
  monitor.analyser.disconnect();
  monitor.mutedOutput.disconnect();
  speakingMonitors.delete(peerId);
  const tile = getTile(peerId);
  if (tile) tile.classList.remove('is-speaking');
}

function monitorSpeaking(peerId, stream) {
  stopSpeakingMonitor(peerId);
  const audioTracks = stream.getAudioTracks().filter((track) => track.readyState === 'live');
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!audioTracks.length || !AudioContextConstructor) return;

  let source;
  let analyser;
  let mutedOutput;
  let monitor;
  try {
    if (!speakingAudioContext || speakingAudioContext.state === 'closed') {
      speakingAudioContext = new AudioContextConstructor();
    }
    source = speakingAudioContext.createMediaStreamSource(new MediaStream(audioTracks));
    analyser = speakingAudioContext.createAnalyser();
    mutedOutput = speakingAudioContext.createGain();
    mutedOutput.gain.value = 0;
    analyser.fftSize = 512;
    source.connect(analyser);
    analyser.connect(mutedOutput);
    mutedOutput.connect(speakingAudioContext.destination);

    const samples = new Float32Array(analyser.fftSize);
    monitor = { source, analyser, mutedOutput, frameId: 0 };
    let speaking = false;
    let lastLoudAt = 0;
    speakingMonitors.set(peerId, monitor);

    if (speakingAudioContext.state === 'suspended') {
      speakingAudioContext.resume().catch((error) => {
        if (speakingMonitors.get(peerId) !== monitor || speakingMonitorWarningShown) return;
        speakingMonitorWarningShown = true;
        showToast(error.message || 'Speaker activity detection is unavailable.', true);
      });
    }

    const updateSpeakingState = () => {
      const tile = getTile(peerId);
      if (!tile || speakingMonitors.get(peerId) !== monitor) {
        stopSpeakingMonitor(peerId);
        return;
      }

      analyser.getFloatTimeDomainData(samples);
      let total = 0;
      for (const sample of samples) total += sample * sample;
      const level = Math.sqrt(total / samples.length);
      const now = performance.now();
      if (level >= 0.035) {
        speaking = true;
        lastLoudAt = now;
      } else if (speaking && now - lastLoudAt > 250) {
        speaking = false;
      }
      tile.classList.toggle('is-speaking', speaking);
      monitor.frameId = requestAnimationFrame(updateSpeakingState);
    };

    monitor.frameId = requestAnimationFrame(updateSpeakingState);
  } catch (error) {
    if (monitor) stopSpeakingMonitor(peerId);
    else {
      if (source) source.disconnect();
      if (analyser) analyser.disconnect();
      if (mutedOutput) mutedOutput.disconnect();
    }
    if (!speakingMonitorWarningShown) {
      speakingMonitorWarningShown = true;
      showToast(error.message || 'Speaker activity detection is unavailable.', true);
    }
  }
}

function stopAllSpeakingMonitors() {
  for (const peerId of speakingMonitors.keys()) stopSpeakingMonitor(peerId);
}

function updateStageLayout(tile) {
  if (tile) {
    const isSharingScreen = tile.classList.contains('sharing-screen');
    (isSharingScreen ? shareStage : cameraStrip).appendChild(tile);
  }
  const hasScreenShare = Boolean(shareStage.querySelector('.video-tile.sharing-screen'));
  const hasCameras = Boolean(cameraStrip.querySelector('.video-tile'));
  videoGrid.classList.toggle('has-screen-share', hasScreenShare);
  videoGrid.classList.toggle('no-cameras', hasScreenShare && !hasCameras);
  boardPanel.classList.toggle('over-share', hasScreenShare);
  boardPanel.classList.toggle('no-camera-share', hasScreenShare && !hasCameras);
}

function makeTile(id, name, isLocal = false) {
  const tile = document.createElement('article');
  tile.className = 'video-tile';
  tile.dataset.peerId = id;

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = name.slice(0, 1).toUpperCase();
  const profile = participantProfiles.get(id);
  if (profile && profile.avatar) {
    const image = document.createElement('img');
    image.src = profile.avatar;
    image.alt = '';
    avatar.replaceChildren(image);
  }

  const video = document.createElement('video');
  video.autoplay = true;
  video.playsInline = true;
  video.muted = true;
  if (isLocal) video.classList.add('local-video');
  video.addEventListener('click', async () => {
    try {
      await video.play();
      tile.classList.remove('video-paused');
    } catch (error) {
      showToast(error.message || 'Unable to start video playback.', true);
    }
  });

  const label = document.createElement('span');
  label.className = 'participant-name';
  const nameText = document.createElement('span');
  nameText.className = 'participant-name-text';
  nameText.textContent = name;
  const reaction = document.createElement('span');
  reaction.className = 'participant-reaction';
  reaction.hidden = true;
  label.append(nameText, reaction);

  tile.append(avatar, video);
  if (!isLocal) {
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.hidden = true;

    const enableAudio = document.createElement('button');
    enableAudio.className = 'audio-playback-hint';
    enableAudio.type = 'button';
    enableAudio.textContent = 'Enable audio';
    enableAudio.addEventListener('click', async (event) => {
      event.stopPropagation();
      try {
        await audio.play();
        tile.classList.remove('audio-blocked');
      } catch (error) {
        showToast(error.message || 'Unable to play participant audio.', true);
      }
    });

    tile.append(audio, enableAudio);
  }
  tile.appendChild(label);
  cameraStrip.appendChild(tile);
  return { tile, video };
}

function getTile(id) {
  return videoGrid.querySelector(`[data-peer-id="${CSS.escape(id)}"]`);
}

function setTileStream(id, stream) {
  const tile = getTile(id);
  if (!tile) return;
  monitorSpeaking(id, stream);
  const video = tile.querySelector('video');
  const videoTracks = stream.getVideoTracks();
  video.srcObject = videoTracks.length ? new MediaStream(videoTracks) : null;
  const audio = tile.querySelector('audio');
  if (audio) {
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length) {
      audio.srcObject = new MediaStream(audioTracks);
      audio.play().then(() => tile.classList.remove('audio-blocked')).catch((error) => {
        if (error.name === 'NotAllowedError') tile.classList.add('audio-blocked');
        else showToast(error.message || 'Participant audio could not start.', true);
      });
    } else {
      audio.pause();
      audio.srcObject = null;
      tile.classList.remove('audio-blocked');
    }
  }
  const hasVideo = id === (peer && peer.id)
    ? isLocalVideoEnabled()
    : participantVideoStates.has(id)
      ? participantVideoStates.get(id)
      : stream.getVideoTracks().some((track) => track.readyState === 'live' && !track.muted);
  tile.classList.toggle('has-video', hasVideo);
  tile.classList.toggle('sharing-screen', id === (peer && peer.id)
    ? Boolean(screenTrack)
    : Boolean(participantScreenStates.get(id)));
  updateStageLayout(tile);
  if (videoTracks.length) {
    video.play().then(() => tile.classList.remove('video-paused')).catch((error) => {
      tile.classList.add('video-paused');
      if (error.name !== 'NotAllowedError') showToast(error.message || 'Video playback could not start.', true);
    });
  } else {
    tile.classList.remove('video-paused');
  }
}

function isLocalVideoEnabled() {
  return Boolean(screenTrack || (cameraTrack && cameraTrack.enabled && cameraTrack.readyState === 'live'));
}

function setParticipantVideoState(peerId, enabled, sharingScreen = false) {
  participantVideoStates.set(peerId, Boolean(enabled));
  participantScreenStates.set(peerId, Boolean(sharingScreen));
  const tile = getTile(peerId);
  if (tile) {
    tile.classList.toggle('has-video', Boolean(enabled));
    tile.classList.toggle('sharing-screen', Boolean(sharingScreen));
    updateStageLayout(tile);
  }
}

function announceVideoState() {
  const message = {
    type: 'media-state',
    peerId: peer.id,
    videoEnabled: isLocalVideoEnabled(),
    screenSharing: Boolean(screenTrack)
  };
  if (isHost) {
    for (const connection of dataConnections.values()) {
      if (connection.open) connection.send(message);
    }
    return;
  }
  for (const connection of dataConnections.values()) {
    if (connection.open) {
      connection.send(message);
      return;
    }
  }
}

function addLocalTile() {
  if (welcomeCard.isConnected) welcomeCard.remove();
  participantProfiles.set(peer.id, localProfile);
  makeTile(peer.id, localProfile.name, true);
  setTileStream(peer.id, localStream);
}

function ensureRemoteTile(peerId) {
  if (getTile(peerId)) return;
  if (welcomeCard.isConnected) welcomeCard.remove();
  const profile = participantProfiles.get(peerId);
  makeTile(peerId, profile ? profile.name : `Participant ${peerId.slice(0, 6)}`);
}

function setParticipantProfile(peerId, profile) {
  if (!profile || typeof profile.name !== 'string') return;
  const safeProfile = {
    name: profile.name.trim().slice(0, 40) || `Participant ${peerId.slice(0, 6)}`,
    avatar: typeof profile.avatar === 'string' && profile.avatar.startsWith('data:image/') ? profile.avatar : ''
  };
  participantProfiles.set(peerId, safeProfile);
  const tile = getTile(peerId);
  if (tile) {
    tile.querySelector('.participant-name-text').textContent = safeProfile.name;
    const avatar = tile.querySelector('.avatar');
    if (safeProfile.avatar) {
      const image = document.createElement('img');
      image.src = safeProfile.avatar;
      image.alt = '';
      avatar.replaceChildren(image);
    } else {
      avatar.textContent = safeProfile.name.slice(0, 1).toUpperCase();
    }
  }
  renderParticipantList();
}

function updateParticipantName(peerId, name) {
  const profile = participantProfiles.get(peerId)
    || (peerId === peer.id ? localProfile : { name: '', avatar: '' });
  const updatedProfile = { ...profile, name };
  if (peerId === peer.id) {
    localProfile = updatedProfile;
  }
  setParticipantProfile(peerId, updatedProfile);
}

function renameParticipant(peerId) {
  if (!isHost || !peer || (peerId !== peer.id && !participantIds.has(peerId))) return;
  const profile = peerId === peer.id ? localProfile : participantProfiles.get(peerId);
  if (!profile) return;
  const name = window.prompt('Rename participant', profile.name);
  if (name === null) return;
  const safeName = name.trim().slice(0, 40);
  if (!safeName) {
    showToast('A participant name cannot be empty.', true);
    return;
  }
  updateParticipantName(peerId, safeName);
  broadcastToParticipants({ type: 'participant-renamed', peerId, name: safeName });
}

function renderParticipantList() {
  if (!participantList) return;
  participantList.replaceChildren();
  if (!peer) return;
  const profiles = [{
    id: peer.id,
    profile: participantProfiles.get(peer.id) || localProfile,
    isYou: true
  }];
  for (const id of participantIds) {
    profiles.push({
      id,
      profile: participantProfiles.get(id) || { name: `Participant ${id.slice(0, 6)}`, avatar: '' },
      isYou: false
    });
  }
  for (const participant of profiles) {
    const item = document.createElement('li');
    item.className = 'participant-row';
    const avatar = document.createElement('span');
    avatar.className = 'participant-avatar';
    avatar.textContent = participant.profile.name.slice(0, 1).toUpperCase();
    if (participant.profile.avatar) {
      const image = document.createElement('img');
      image.src = participant.profile.avatar;
      image.alt = '';
      avatar.replaceChildren(image);
    }
    const name = document.createElement('span');
    name.className = 'participant-row-name';
    name.textContent = participant.profile.name;
    const tag = document.createElement('span');
    tag.className = 'participant-tag';
    tag.textContent = participant.isYou ? 'You' : '';
    item.append(avatar, name, tag);
    if (isHost) {
      const renameButton = document.createElement('button');
      renameButton.className = 'rename-participant';
      renameButton.type = 'button';
      renameButton.dataset.peerId = participant.id;
      renameButton.textContent = 'Rename';
      item.appendChild(renameButton);
    }
    participantList.appendChild(item);
  }
}

function renderPendingRequests() {
  if (!pendingList || !waitingSection) return;
  pendingList.replaceChildren();
  waitingSection.hidden = !isHost || pendingRequests.size === 0;
  document.getElementById('waiting-count').textContent = String(pendingRequests.size);
  if (!isHost) return;

  for (const [peerId, request] of pendingRequests) {
    const profile = request.profile;
    const item = document.createElement('li');
    item.className = 'participant-row pending-row';
    const avatar = document.createElement('span');
    avatar.className = 'participant-avatar';
    avatar.textContent = profile.name.slice(0, 1).toUpperCase();
    if (profile.avatar) {
      const image = document.createElement('img');
      image.src = profile.avatar;
      image.alt = '';
      avatar.replaceChildren(image);
    }
    const name = document.createElement('span');
    name.className = 'participant-row-name';
    name.textContent = profile.name;
    const actions = document.createElement('span');
    actions.className = 'pending-actions';
    for (const [decision, label] of [['decline', 'Decline'], ['admit', 'Admit']]) {
      const button = document.createElement('button');
      button.className = `approval-action${decision === 'admit' ? ' admit' : ''}`;
      button.type = 'button';
      button.dataset.peerId = peerId;
      button.dataset.decision = decision;
      button.textContent = label;
      actions.appendChild(button);
    }
    item.append(avatar, name, actions);
    pendingList.appendChild(item);
  }
}

function setApprovalBanner(visible, title = '', copy = '') {
  approvalBanner.hidden = !visible;
  if (title) approvalTitle.textContent = title;
  if (copy) approvalCopy.textContent = copy;
}

function removeRemote(peerId) {
  const call = calls.get(peerId);
  if (call) {
    calls.delete(peerId);
    call.close();
  }
  stopSpeakingMonitor(peerId);
  const tile = getTile(peerId);
  if (tile) tile.remove();
  const reactionTimer = reactionTimers.get(peerId);
  if (reactionTimer) window.clearTimeout(reactionTimer);
  reactionTimers.delete(peerId);
  participantIds.delete(peerId);
  participantProfiles.delete(peerId);
  participantVideoStates.delete(peerId);
  participantScreenStates.delete(peerId);
  updateStageLayout(null);
  updateParticipantCount();
  if (participantIds.size === 0 && peer && !isHost) setStatus('Waiting for others...', 'waiting');
  if (!videoGrid.querySelector('.video-tile')) cameraStrip.appendChild(welcomeCard);
}

function outgoingStream() {
  const tracks = localStream.getAudioTracks();
  tracks.push(screenTrack || cameraTrack || ensurePlaceholderVideoTrack());
  return new MediaStream(tracks.filter(Boolean));
}

function ensurePlaceholderVideoTrack() {
  if (placeholderVideoTrack && placeholderVideoTrack.readyState === 'live') return placeholderVideoTrack;
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const context = canvas.getContext('2d');
  if (!context || typeof canvas.captureStream !== 'function') {
    throw new Error('This browser cannot initialize a video connection for screen sharing.');
  }
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  placeholderVideoTrack = canvas.captureStream(1).getVideoTracks()[0];
  if (!placeholderVideoTrack) throw new Error('Could not initialize the video connection.');
  placeholderVideoTrack.enabled = false;
  return placeholderVideoTrack;
}

function getSender(call, kind) {
  const connection = call.peerConnection;
  if (!connection) return null;
  return connection.getSenders().find((sender) =>
    (sender.track && sender.track.kind === kind)
    || connection.getTransceivers().some((transceiver) => transceiver.sender === sender && transceiver.receiver.track.kind === kind)
  ) || null;
}

async function addOutgoingTrack(track) {
  for (const call of calls.values()) {
    const sender = getSender(call, track.kind);
    if (sender) await sender.replaceTrack(track);
    else if (call.peerConnection) call.peerConnection.addTrack(track, localStream);
  }
}

async function acquireTrack(kind) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Media access is unavailable in this environment.');
  }
  const stream = await navigator.mediaDevices.getUserMedia(kind === 'audio'
    ? { audio: true, video: false }
    : { audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
  const track = stream.getTracks()[0];
  if (!track) throw new Error(`No ${kind} track was provided.`);
  try {
    localStream.addTrack(track);
    if (kind === 'video') cameraTrack = track;
    await addOutgoingTrack(kind === 'video' && screenTrack ? screenTrack : track);
    setTileStream(peer.id, outgoingStream());
    if (kind === 'video') announceVideoState();
  } catch (error) {
    localStream.removeTrack(track);
    track.stop();
    if (kind === 'video') cameraTrack = null;
    throw error;
  }
}

function ensureCall(peerId) {
  if (!peer || !localStream || !hasMeetingAccess || !participantIds.has(peerId) || peerId === peer.id || calls.has(peerId)) return;
  if (peer.id.localeCompare(peerId) > 0) return;

  const call = peer.call(peerId, outgoingStream());
  if (call) wireCall(peerId, call);
}

function wireCall(peerId, call) {
  if (calls.has(peerId)) {
    call.close();
    return;
  }
  calls.set(peerId, call);
  ensureRemoteTile(peerId);
  call.on('stream', (stream) => {
    setTileStream(peerId, stream);
    participantIds.add(peerId);
    updateParticipantCount();
    setStatus('In a call', 'live');
  });
  call.on('close', () => {
    if (calls.get(peerId) === call) calls.delete(peerId);
    stopSpeakingMonitor(peerId);
    const reactionTimer = reactionTimers.get(peerId);
    if (reactionTimer) window.clearTimeout(reactionTimer);
    reactionTimers.delete(peerId);
    const tile = getTile(peerId);
    if (tile) tile.remove();
    updateStageLayout(null);
  });
  call.on('error', (error) => {
    showToast(`Call connection failed: ${error.message || 'unknown error'}`, true);
  });
}

function currentRoster(excludedPeerId = '') {
  return [peer.id, ...participantIds]
    .filter((id) => id !== excludedPeerId)
    .map((id) => ({
      peerId: id,
      profile: participantProfiles.get(id) || localProfile,
      videoEnabled: id === peer.id ? isLocalVideoEnabled() : Boolean(participantVideoStates.get(id)),
      screenSharing: id === peer.id ? Boolean(screenTrack) : Boolean(participantScreenStates.get(id))
    }));
}

function sendParticipantRoster(connection, excludedPeerId = '') {
  if (!connection.open) return;
  connection.send({
    type: 'roster',
    participants: currentRoster(excludedPeerId),
    chatHistory: chatHistory.slice(-MAX_CHAT_HISTORY)
  });
  for (const item of boardItems.values()) {
    if (connection.open) connection.send({ type: 'board-item', item });
  }
}

function approvePendingRequest(peerId) {
  const request = pendingRequests.get(peerId);
  if (!isHost || !request) return;
  if (!request.connection.open) {
    pendingRequests.delete(peerId);
    updateParticipantCount();
    return;
  }

  setParticipantProfile(peerId, request.profile);
  setParticipantVideoState(peerId, request.videoEnabled, request.screenSharing);
  participantIds.add(peerId);
  pendingRequests.delete(peerId);
  updateParticipantCount();
  sendParticipantRoster(request.connection, peerId);
  setStatus('In a call', 'live');
}

function announceApprovedParticipant(peerId) {
  const joiningConnection = dataConnections.get(peerId);
  for (const [memberId, connection] of dataConnections) {
    if (memberId !== peerId && participantIds.has(memberId) && connection.open) {
      connection.send({
        type: 'participant-joined',
        peerId,
        profile: participantProfiles.get(peerId),
        videoEnabled: Boolean(participantVideoStates.get(peerId)),
        screenSharing: Boolean(participantScreenStates.get(peerId))
      });
      if (joiningConnection && joiningConnection.open) {
        joiningConnection.send({
          type: 'participant-joined',
          peerId: memberId,
          profile: participantProfiles.get(memberId) || localProfile,
          videoEnabled: Boolean(participantVideoStates.get(memberId)),
          screenSharing: Boolean(participantScreenStates.get(memberId))
        });
      }
    }
  }
  ensureCall(peerId);
}

function declinePendingRequest(peerId) {
  const request = pendingRequests.get(peerId);
  if (!isHost || !request) return;
  pendingRequests.delete(peerId);
  participantProfiles.delete(peerId);
  participantVideoStates.delete(peerId);
  participantScreenStates.delete(peerId);
  updateParticipantCount();
  if (request.connection.open) request.connection.send({ type: 'declined' });
  showToast('Join request declined.');
}

function broadcastToParticipants(message) {
  for (const [peerId, connection] of dataConnections) {
    if (participantIds.has(peerId) && connection.open) connection.send(message);
  }
}

function sendToHost(message) {
  const connection = dataConnections.get(hostPeerId);
  if (!connection || !connection.open) {
    showToast('Could not reach the meeting host.', true);
    return false;
  }
  connection.send(message);
  return true;
}

function createEventId() {
  return `${peer.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function renderChatHistory() {
  chatMessages.replaceChildren();
  if (!chatHistory.length) {
    const empty = document.createElement('li');
    empty.className = 'chat-empty';
    empty.textContent = 'Messages in this meeting appear here.';
    chatMessages.appendChild(empty);
    return;
  }
  for (const entry of chatHistory) {
    const item = document.createElement('li');
    item.className = `chat-message${entry.authorId === (peer && peer.id) ? ' is-you' : ''}`;
    const author = document.createElement('strong');
    author.textContent = entry.authorName;
    const body = document.createElement('p');
    body.textContent = entry.body;
    item.append(author, body);
    chatMessages.appendChild(item);
  }
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function appendChatMessage(entry) {
  if (!entry || typeof entry.body !== 'string' || typeof entry.authorName !== 'string') return;
  chatHistory.push({
    authorId: typeof entry.authorId === 'string' ? entry.authorId : '',
    authorName: entry.authorName.slice(0, 40),
    body: entry.body.slice(0, 500)
  });
  if (chatHistory.length > MAX_CHAT_HISTORY) chatHistory.shift();
  renderChatHistory();
}

function loadChatHistory(entries) {
  if (!Array.isArray(entries)) return;
  chatHistory.length = 0;
  for (const entry of entries.slice(-MAX_CHAT_HISTORY)) appendChatMessage(entry);
  renderChatHistory();
}

function sendChatMessage(rawBody) {
  const body = rawBody.trim().slice(0, 500);
  if (!body || !hasMeetingAccess) return;
  if (!isHost) {
    sendToHost({ type: 'chat-send', body });
    return;
  }
  const message = {
    type: 'chat-event',
    authorId: peer.id,
    authorName: localProfile.name,
    body
  };
  appendChatMessage(message);
  broadcastToParticipants(message);
}

function showReaction(peerId, emoji) {
  if (!REACTION_EMOJIS.includes(emoji)) return;
  const tile = getTile(peerId);
  if (!tile) return;
  const reaction = tile.querySelector('.participant-reaction');
  if (!reaction) return;
  reaction.textContent = emoji;
  reaction.hidden = false;
  const previousTimer = reactionTimers.get(peerId);
  if (previousTimer) window.clearTimeout(previousTimer);
  reactionTimers.set(peerId, window.setTimeout(() => {
    reaction.hidden = true;
    reactionTimers.delete(peerId);
  }, 5000));
}

function sendReaction(emoji) {
  if (!REACTION_EMOJIS.includes(emoji) || !hasMeetingAccess) return;
  if (!isHost) {
    sendToHost({ type: 'reaction-send', emoji });
    return;
  }
  showReaction(peer.id, emoji);
  broadcastToParticipants({ type: 'reaction-event', peerId: peer.id, emoji });
}

function makeBoardItemId() {
  return createEventId();
}

function normalizeBoardItem(input, authorId, authorName, id) {
  if (!input || (input.type !== 'stroke' && input.type !== 'text')) return null;
  const safeAuthorName = typeof authorName === 'string' ? authorName.slice(0, 40) : 'Participant';
  const color = typeof input.color === 'string' && /^#[\da-f]{6}$/i.test(input.color)
    ? input.color
    : '#f4c95d';
  if (input.type === 'text') {
    if (typeof input.text !== 'string') return null;
    const text = input.text.trim().slice(0, 240);
    if (!text || !Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
    return {
      id,
      authorId,
      authorName: safeAuthorName,
      type: 'text',
      text,
      x: Math.max(0, Math.min(1, input.x)),
      y: Math.max(0, Math.min(1, input.y)),
      color
    };
  }
  if (!Array.isArray(input.points) || !input.points.length) return null;
  const points = input.points.slice(0, MAX_BOARD_POINTS)
    .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))
    .map((point) => ({
      x: Math.max(0, Math.min(1, point.x)),
      y: Math.max(0, Math.min(1, point.y))
    }));
  if (!points.length) return null;
  return {
    id,
    authorId,
    authorName: safeAuthorName,
    type: 'stroke',
    points,
    color
  };
}

function drawBoardItem(context, item, width, height) {
  context.strokeStyle = item.color;
  context.fillStyle = item.color;
  if (item.type === 'text') {
    context.font = '600 22px system-ui, sans-serif';
    context.fillText(item.text, item.x * width, item.y * height, width * 0.8);
    return;
  }
  if (!item.points.length) return;
  context.beginPath();
  context.lineWidth = 4;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.moveTo(item.points[0].x * width, item.points[0].y * height);
  for (const point of item.points.slice(1)) {
    context.lineTo(point.x * width, point.y * height);
  }
  context.stroke();
}

function drawBoard() {
  const bounds = boardCanvas.getBoundingClientRect();
  const context = boardCanvas.getContext('2d');
  if (!context || !bounds.width || !bounds.height) return;
  const scale = window.devicePixelRatio || 1;
  const width = Math.round(bounds.width * scale);
  const height = Math.round(bounds.height * scale);
  if (boardCanvas.width !== width || boardCanvas.height !== height) {
    boardCanvas.width = width;
    boardCanvas.height = height;
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, bounds.width, bounds.height);
  for (const item of boardItems.values()) drawBoardItem(context, item, bounds.width, bounds.height);
  if (activeBoardStroke) drawBoardItem(context, activeBoardStroke, bounds.width, bounds.height);
}

function revealSharedBoard() {
  boardPanel.hidden = false;
  chatPanel.hidden = true;
  participantPanel.hidden = true;
  boardPanel.classList.toggle('over-share', videoGrid.classList.contains('has-screen-share'));
  boardPanel.classList.toggle('no-camera-share', videoGrid.classList.contains('no-cameras'));
  window.requestAnimationFrame(drawBoard);
}

function boardPoint(event) {
  const bounds = boardCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
  };
}

function findBoardItemAt(point) {
  const bounds = boardCanvas.getBoundingClientRect();
  const x = point.x * bounds.width;
  const y = point.y * bounds.height;
  const items = [...boardItems.values()].reverse();
  for (const item of items) {
    if (item.type === 'text') {
      const left = item.x * bounds.width;
      const top = item.y * bounds.height - 24;
      const right = left + Math.min(item.text.length * 14, bounds.width * 0.8);
      if (x >= left - 12 && x <= right + 12 && y >= top - 8 && y <= top + 18) return item;
      continue;
    }
    for (const strokePoint of item.points) {
      if (Math.hypot(x - strokePoint.x * bounds.width, y - strokePoint.y * bounds.height) < 22) return item;
    }
  }
  return null;
}

function commitBoardItem(input) {
  if (!hasMeetingAccess) return;
  if (isHost) {
    if (boardItems.size >= MAX_BOARD_ITEMS) {
      showToast('The shared board is full. Erase an item before adding more.', true);
      return;
    }
    const item = normalizeBoardItem(input, peer.id, localProfile.name, makeBoardItemId());
    if (!item) return;
    boardItems.set(item.id, item);
    revealSharedBoard();
    drawBoard();
    broadcastToParticipants({ type: 'board-item', item });
    return;
  }
  sendToHost({ type: 'board-item-send', item: input });
}

function acceptBoardItem(senderId, input) {
  if (boardItems.size >= MAX_BOARD_ITEMS) return;
  const profile = participantProfiles.get(senderId);
  if (!profile) return;
  const item = normalizeBoardItem(input, senderId, profile.name, makeBoardItemId());
  if (!item) return;
  boardItems.set(item.id, item);
  revealSharedBoard();
  drawBoard();
  broadcastToParticipants({ type: 'board-item', item });
}

function deleteBoardItem(itemId) {
  const item = boardItems.get(itemId);
  if (!item) return;
  if (isHost) {
    boardItems.delete(itemId);
    drawBoard();
    broadcastToParticipants({ type: 'board-item-deleted', itemId });
  } else if (item.authorId === peer.id) {
    sendToHost({ type: 'board-item-delete', itemId });
  } else {
    showToast('You can erase your own marks. The host can erase anyone’s.', true);
  }
}

function clearSharedBoard() {
  if (!isHost || !boardItems.size) return;
  if (!window.confirm('Clear every drawing and text item from the shared board?')) return;
  boardItems.clear();
  drawBoard();
  broadcastToParticipants({ type: 'board-cleared' });
}

function handleSessionFeatureMessage(message, senderId) {
  if (isHost) {
    if (!participantIds.has(senderId)) return false;
    if (message.type === 'chat-send' && typeof message.body === 'string') {
      const body = message.body.trim().slice(0, 500);
      const profile = participantProfiles.get(senderId);
      if (body && profile) {
        const event = { type: 'chat-event', authorId: senderId, authorName: profile.name, body };
        appendChatMessage(event);
        broadcastToParticipants(event);
      }
      return true;
    }
    if (message.type === 'reaction-send') {
      const now = Date.now();
      if (REACTION_EMOJIS.includes(message.emoji) && now - (reactionCooldowns.get(senderId) || 0) > 400) {
        reactionCooldowns.set(senderId, now);
        showReaction(senderId, message.emoji);
        broadcastToParticipants({ type: 'reaction-event', peerId: senderId, emoji: message.emoji });
      }
      return true;
    }
    if (message.type === 'board-item-send') {
      acceptBoardItem(senderId, message.item);
      return true;
    }
    if (message.type === 'board-item-delete' && typeof message.itemId === 'string') {
      const item = boardItems.get(message.itemId);
      if (item && item.authorId === senderId) {
        boardItems.delete(message.itemId);
        drawBoard();
        broadcastToParticipants({ type: 'board-item-deleted', itemId: message.itemId });
      }
      return true;
    }
    return false;
  }

  if (senderId !== hostPeerId || !hasMeetingAccess) return false;
  if (message.type === 'chat-event') {
    appendChatMessage(message);
    return true;
  }
  if (message.type === 'participant-renamed' && typeof message.peerId === 'string' && typeof message.name === 'string') {
    if (message.peerId === peer.id || participantIds.has(message.peerId)) {
      updateParticipantName(message.peerId, message.name.trim().slice(0, 40));
    }
    return true;
  }
  if (message.type === 'reaction-event') {
    if (typeof message.peerId === 'string' && (message.peerId === hostPeerId || participantIds.has(message.peerId))) {
      showReaction(message.peerId, message.emoji);
    }
    return true;
  }
  if (message.type === 'board-item') {
    if (boardItems.size < MAX_BOARD_ITEMS || boardItems.has(message.item && message.item.id)) {
      const item = message.item;
      if (item && typeof item.id === 'string' && typeof item.authorId === 'string') {
        const clean = normalizeBoardItem(item, item.authorId, item.authorName || 'Participant', item.id);
        if (clean) {
          boardItems.set(clean.id, clean);
          revealSharedBoard();
          drawBoard();
        }
      }
    }
    return true;
  }
  if (message.type === 'board-item-deleted' && typeof message.itemId === 'string') {
    boardItems.delete(message.itemId);
    drawBoard();
    return true;
  }
  if (message.type === 'board-cleared') {
    boardItems.clear();
    drawBoard();
    return true;
  }
  return false;
}

function handleRoomMessage(message, senderId = '') {
  if (!message || typeof message.type !== 'string') return;

  if (isHost && message.type === 'join' && typeof message.peerId === 'string' && message.peerId === senderId) {
    const joiningConnection = dataConnections.get(senderId);
    if (!joiningConnection || !joiningConnection.open) return;
    setParticipantProfile(senderId, message.profile);
    if (participantIds.has(senderId)) {
      sendParticipantRoster(joiningConnection, senderId);
      return;
    }
    pendingRequests.set(senderId, {
      connection: joiningConnection,
      profile: participantProfiles.get(senderId) || { name: `Player ${senderId.slice(0, 6)}`, avatar: '' },
      videoEnabled: Boolean(message.videoEnabled),
      screenSharing: Boolean(message.screenSharing)
    });
    joiningConnection.send({ type: 'waiting' });
    updateParticipantCount();
    participantPanel.hidden = false;
    document.getElementById('show-participants').setAttribute('aria-expanded', 'true');
    return;
  }

  if (isHost && message.type === 'admitted-ack' && message.peerId === senderId && participantIds.has(senderId)) {
    announceApprovedParticipant(senderId);
    return;
  }

  if (!isHost && senderId === hostPeerId && message.type === 'waiting') {
    setApprovalBanner(true, 'Host has been notified', 'Your mic and camera stay private until the host admits you.');
    setStatus('Waiting for host approval', 'waiting');
    return;
  }

  if (!isHost && senderId === hostPeerId && message.type === 'declined') {
    const requestedRoomId = roomInput.value.trim();
    leaveMeeting(false);
    roomInput.value = requestedRoomId;
    setStatus('Request declined');
    showToast('The host did not approve your request to join.', true);
    return;
  }

  if (!isHost && senderId === hostPeerId && message.type === 'roster'
    && (Array.isArray(message.participants) || Array.isArray(message.peerIds))) {
    hasMeetingAccess = true;
    setApprovalBanner(false);
    loadChatHistory(message.chatHistory);
    const roster = message.participants || message.peerIds.map((peerId) => ({ peerId }));
    for (const entry of roster) {
      const memberId = typeof entry === 'string' ? entry : entry.peerId;
      if (typeof memberId !== 'string' || memberId === peer.id) continue;
      if (entry.profile) setParticipantProfile(memberId, entry.profile);
      if (typeof entry.videoEnabled === 'boolean') {
        setParticipantVideoState(memberId, entry.videoEnabled, Boolean(entry.screenSharing));
      }
      participantIds.add(memberId);
      ensureRemoteTile(memberId);
      if (memberId === hostPeerId) ensureCall(memberId);
    }
    updateParticipantCount();
    updateControls(true);
    setStatus(participantIds.size ? 'In a call' : 'Waiting for others...', participantIds.size ? 'live' : 'waiting');
    const hostConnection = dataConnections.get(hostPeerId);
    if (hostConnection && hostConnection.open) {
      hostConnection.send({ type: 'admitted-ack', peerId: peer.id });
    }
    return;
  }

  if (!isHost && hasMeetingAccess && senderId === hostPeerId
    && message.type === 'participant-joined' && typeof message.peerId === 'string') {
    setParticipantProfile(message.peerId, message.profile);
    setParticipantVideoState(message.peerId, Boolean(message.videoEnabled), Boolean(message.screenSharing));
    participantIds.add(message.peerId);
    ensureRemoteTile(message.peerId);
    ensureCall(message.peerId);
    updateParticipantCount();
    return;
  }

  if (handleSessionFeatureMessage(message, senderId)) return;

  const validMediaState = isHost
    ? message.peerId === senderId && (participantIds.has(senderId) || pendingRequests.has(senderId))
    : senderId === hostPeerId && hasMeetingAccess && participantIds.has(message.peerId);
  if (message.type === 'media-state' && typeof message.peerId === 'string'
    && validMediaState && typeof message.videoEnabled === 'boolean') {
    setParticipantVideoState(message.peerId, message.videoEnabled, Boolean(message.screenSharing));
    if (isHost) {
      const pendingRequest = pendingRequests.get(senderId);
      if (pendingRequest) {
        pendingRequest.videoEnabled = message.videoEnabled;
        pendingRequest.screenSharing = Boolean(message.screenSharing);
        updateParticipantCount();
        return;
      }
      for (const [memberId, connection] of dataConnections) {
        if (memberId !== message.peerId && participantIds.has(memberId) && connection.open) connection.send(message);
      }
    }
    return;
  }

  if ((!isHost && senderId === hostPeerId || isHost && message.peerId === senderId)
    && message.type === 'participant-left' && typeof message.peerId === 'string') {
    removeRemote(message.peerId);
  }
}

function attachHostConnection(connection) {
  if (!isHost) hostPeerId = connection.peer;
  dataConnections.set(connection.peer, connection);
  connection.on('data', (message) => handleRoomMessage(message, connection.peer));
  connection.on('close', () => {
    dataConnections.delete(connection.peer);
    if (!isHost || !peer) {
      if (peer && !peer.destroyed) {
        setStatus('Meeting host disconnected', '');
        showToast('The meeting host disconnected.', true);
      }
      return;
    }
    const wasPending = pendingRequests.delete(connection.peer);
    if (!participantIds.has(connection.peer)) {
      if (wasPending) {
        participantProfiles.delete(connection.peer);
        participantVideoStates.delete(connection.peer);
        participantScreenStates.delete(connection.peer);
        updateParticipantCount();
      }
      return;
    }
    for (const memberConnection of dataConnections.values()) {
      if (participantIds.has(memberConnection.peer) && memberConnection.open) {
        memberConnection.send({ type: 'participant-left', peerId: connection.peer });
      }
    }
    removeRemote(connection.peer);
  });
  connection.on('error', (error) => showToast(`Meeting connection error: ${error.message}`, true));
  if (!isHost) {
    connection.on('open', () => {
      connection.send({
        type: 'join',
        peerId: peer.id,
        profile: localProfile,
        videoEnabled: isLocalVideoEnabled()
      });
      setStatus('Connected to meeting...', 'waiting');
    });
  }
}

function setupPeerHandlers() {
  peer.on('call', (call) => {
    if (!hasMeetingAccess || !participantIds.has(call.peer)) {
      call.close();
      return;
    }
    call.answer(outgoingStream());
    wireCall(call.peer, call);
  });

  peer.on('connection', (connection) => {
    if (isHost) attachHostConnection(connection);
  });

  peer.on('disconnected', () => {
    if (peer && !peer.destroyed) {
      setStatus('Reconnecting to signaling...', 'waiting');
      peer.reconnect();
    }
  });

  peer.on('error', (error) => {
    let message = error.message || 'Peer connection error';
    if (error.type === 'peer-unavailable') message = 'That Meeting ID is not available. Check the ID and try again.';
    if (error.type === 'unavailable-id') message = 'That Meeting ID is already in use. Create a different meeting.';
    if (error.type === 'peer-unavailable' || error.type === 'unavailable-id' || error.type === 'invalid-id') {
      const enteredRoomId = roomInput.value;
      leaveMeeting(false);
      if (error.type === 'peer-unavailable') roomInput.value = enteredRoomId;
      setStatus(message);
      showToast(message, true);
      return;
    }
    showToast(message, true);
    setStatus(message);
  });
}

async function acquireMedia() {
  if (!document.getElementById('prejoin-mic').checked && !document.getElementById('prejoin-camera').checked) {
    localStream = new MediaStream();
    cameraTrack = null;
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Camera and microphone access is unavailable in this environment.');
  }
  localStream = await navigator.mediaDevices.getUserMedia({
    audio: document.getElementById('prejoin-mic').checked,
    video: document.getElementById('prejoin-camera').checked
      ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } }
      : false
  });
  cameraTrack = localStream.getVideoTracks()[0] || null;
}

async function createRoom() {
  if (joining || peer) return;
  setBusy(true);
  try {
    await acquireMedia();
    isHost = true;
    hasMeetingAccess = true;
    peer = new Peer(undefined, {
      config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
    });
    setupPeerHandlers();
    peer.on('open', (roomId) => {
      joining = false;
      clearLoading();
      startMeetingClock();
      roomInput.value = roomId;
      roomInput.disabled = false;
      createButton.disabled = true;
      joinButton.disabled = true;
      addLocalTile();
      updateControls(true);
      updateParticipantCount();
      setStatus('Meeting ready - invite someone', 'live');
      showToast('Meeting created. Keep this page open while people join; invite them from the People panel.');
    });
  } catch (error) {
    stopLocalMedia();
    setBusy(false);
    clearLoading();
    setStatus('Not in a call');
    showToast(error.message || 'Unable to start your camera and microphone.', true);
  }
}

async function joinRoom() {
  const roomId = roomInput.value.trim();
  if (joining || peer) return;
  if (!roomId) {
    showToast('Paste a Meeting ID first.', true);
    roomInput.focus();
    return;
  }
  setBusy(true);
  try {
    await acquireMedia();
    isHost = false;
    hasMeetingAccess = false;
    hostPeerId = null;
    peer = new Peer(undefined, {
      config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
    });
    setupPeerHandlers();
    peer.on('open', () => {
      joining = false;
      clearLoading();
      startMeetingClock();
      addLocalTile();
      updateControls(true);
      updateParticipantCount();
      const connection = peer.connect(roomId, { reliable: true });
      attachHostConnection(connection);
      setApprovalBanner(true, 'Contacting the host', 'Your mic and camera stay private until the host admits you.');
      setStatus('Joining meeting...', 'waiting');
    });
  } catch (error) {
    stopLocalMedia();
    setBusy(false);
    clearLoading();
    setStatus('Not in a call');
    showToast(error.message || 'Unable to join the meeting.', true);
  }
}

function stopLocalMedia() {
  if (screenTrack) {
    screenTrack.onended = null;
    screenTrack.stop();
    screenTrack = null;
  }
  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }
  if (placeholderVideoTrack) {
    placeholderVideoTrack.stop();
    placeholderVideoTrack = null;
  }
  cameraTrack = null;
}

function leaveMeeting(showMessage = true) {
  const hadCall = Boolean(peer);
  clearLoading();
  stopMeetingClock();
  for (const connection of dataConnections.values()) connection.close();
  dataConnections.clear();
  for (const call of calls.values()) call.close();
  calls.clear();
  for (const timer of reactionTimers.values()) window.clearTimeout(timer);
  reactionTimers.clear();
  reactionCooldowns.clear();
  pendingRequests.clear();
  participantIds.clear();
  participantProfiles.clear();
  participantVideoStates.clear();
  participantScreenStates.clear();
  chatHistory.length = 0;
  boardItems.clear();
  renderChatHistory();
  drawBoard();
  if (peer) {
    peer.destroy();
    peer = null;
  }
  stopAllSpeakingMonitors();
  stopLocalMedia();
  isHost = false;
  hasMeetingAccess = false;
  hostPeerId = null;
  joining = false;
  setApprovalBanner(false);
  cameraStrip.replaceChildren(welcomeCard);
  shareStage.replaceChildren();
  videoGrid.classList.remove('has-screen-share', 'no-cameras');
  participantPanel.hidden = true;
  document.getElementById('show-participants').setAttribute('aria-expanded', 'false');
  roomInput.value = '';
  roomInput.disabled = false;
  createButton.disabled = false;
  joinButton.disabled = false;
  updateControls(false);
  updateParticipantCount();
  setStatus('Not in a call');
  if (hadCall && showMessage) showToast('You left the meeting.');
}

async function copyTextToClipboard(value, successMessage, failureMessage) {
  try {
    await navigator.clipboard.writeText(value);
    showToast(successMessage);
  } catch {
    const temporaryInput = document.createElement('textarea');
    temporaryInput.value = value;
    temporaryInput.style.position = 'fixed';
    temporaryInput.style.opacity = '0';
    document.body.appendChild(temporaryInput);
    temporaryInput.select();
    const copied = document.execCommand('copy');
    temporaryInput.remove();
    if (copied) showToast(successMessage);
    else showToast(failureMessage, true);
  }
}

async function copyRoomId() {
  const roomId = roomInput.value.trim();
  if (!roomId) return;
  await copyTextToClipboard(roomId, 'Meeting ID copied.', 'Could not access the clipboard. Copy the Meeting ID manually.');
}

async function copyInviteLink() {
  const roomId = roomInput.value.trim();
  if (!roomId) return;
  const inviteUrl = new URL(window.location.href);
  inviteUrl.searchParams.set('room', roomId);
  await copyTextToClipboard(
    inviteUrl.toString(),
    'Meeting invite link copied.',
    'Could not access the clipboard. Copy the invite link manually.'
  );
}

function screenShareErrorMessage(error) {
  const message = error && typeof error.message === 'string' ? error.message : '';
  if ((error && error.name === 'NotSupportedError') || /not supported/i.test(message)) {
    return 'This preview cannot capture your screen. Open Squadcaster over HTTPS or localhost in Chrome or Edge to share.';
  }
  return message || 'Unable to share your screen.';
}

async function toggleScreenShare() {
  if (!localStream || sharingScreenPending) return;
  setShareLoading(true);
  if (screenTrack) {
    try {
      await stopScreenShare();
    } catch (error) {
      showToast(error.message || 'Unable to stop screen sharing.', true);
    } finally {
      setShareLoading(false);
    }
    return;
  }
  try {
    if (!window.isSecureContext) {
      throw new Error('Screen sharing needs a secure page. Open this meeting over HTTPS or from localhost.');
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      throw new Error('Screen sharing requires HTTPS or localhost in a browser that supports screen capture.');
    }
    const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    screenTrack = screenStream.getVideoTracks()[0];
    if (!screenTrack || screenTrack.readyState !== 'live') {
      screenStream.getTracks().forEach((track) => track.stop());
      screenTrack = null;
      throw new Error('No active screen was selected. Choose a screen or window and try again.');
    }
    localStream.addTrack(screenTrack);
    screenTrack.onended = () => {
      stopScreenShare().catch((error) => showToast(error.message || 'Unable to stop screen sharing.', true));
    };
    await addOutgoingTrack(screenTrack);
    setTileStream(peer.id, outgoingStream());
    const localTile = getTile(peer.id);
    if (localTile) localTile.querySelector('video').classList.remove('local-video');
    document.getElementById('share-label').textContent = 'Stop sharing';
    shareButton.classList.add('is-off');
    announceVideoState();
  } catch (error) {
    let cleanupMessage = '';
    if (screenTrack) {
      try {
        await stopScreenShare();
      } catch (cleanupError) {
        cleanupMessage = cleanupError.message || 'Unable to restore your previous video track.';
      }
    }
    const wasCancelled = error.name === 'NotAllowedError';
    const message = wasCancelled
      ? 'Screen sharing was cancelled. Choose a screen or window when you are ready.'
      : screenShareErrorMessage(error);
    showToast(cleanupMessage ? `${message} ${cleanupMessage}` : message, !wasCancelled || Boolean(cleanupMessage));
  } finally {
    setShareLoading(false);
  }
}

async function stopScreenShare() {
  if (!screenTrack) return;
  const previousTrack = screenTrack;
  screenTrack = null;
  previousTrack.onended = null;
  previousTrack.stop();
  if (localStream) localStream.removeTrack(previousTrack);
  let replacementError = null;
  for (const call of calls.values()) {
    const sender = getSender(call, 'video');
    if (sender) {
      try {
        await sender.replaceTrack(cameraTrack || null);
      } catch (error) {
        if (!replacementError) replacementError = error;
      }
    }
  }
  if (peer) {
    setTileStream(peer.id, outgoingStream());
    const localTile = getTile(peer.id);
    if (localTile) {
      localTile.querySelector('video').classList.toggle('local-video', Boolean(cameraTrack));
      localTile.classList.toggle('has-video', Boolean(cameraTrack && cameraTrack.enabled));
    }
  }
  document.getElementById('share-label').textContent = 'Share screen';
  shareButton.classList.remove('is-off');
  shareButton.classList.remove('is-loading');
  shareButton.setAttribute('aria-busy', 'false');
  if (peer) announceVideoState();
  if (replacementError) throw replacementError;
}

function openPrejoin(intent) {
  meetingIntent = intent;
  document.getElementById('prejoin-title').textContent = intent === 'create' ? 'Start a meeting' : 'Ready to join?';
  document.getElementById('start-meeting').textContent = intent === 'create' ? 'Start meeting' : 'Join meeting';
  if (!displayNameInput.value) displayNameInput.value = localProfile.name === 'Guest' ? '' : localProfile.name;
  prejoinDialog.showModal();
  displayNameInput.focus();
}

let avatarReadPromise = Promise.resolve();

function readProfilePhoto(input) {
  const file = input.files && input.files[0];
  if (!file) {
    selectedAvatar = '';
    avatarReadPromise = Promise.resolve();
    return;
  }
  avatarReadPromise = new Promise((resolve) => {
    if (!file.type.startsWith('image/')) {
      showToast('Choose an image file for your profile photo.', true);
      input.value = '';
      resolve();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        const size = 128;
        const cropSize = Math.min(image.width, image.height);
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        if (!context) {
          showToast('Could not prepare that profile photo.', true);
          resolve();
          return;
        }
        context.drawImage(
          image,
          (image.width - cropSize) / 2,
          (image.height - cropSize) / 2,
          cropSize,
          cropSize,
          0,
          0,
          size,
          size
        );
        selectedAvatar = canvas.toDataURL('image/jpeg', 0.78);
        resolve();
      };
      image.onerror = () => {
        showToast('Could not load that profile photo.', true);
        resolve();
      };
      image.src = reader.result;
    };
    reader.onerror = () => {
      showToast('Could not read that profile photo.', true);
      resolve();
    };
    reader.readAsDataURL(file);
  });
}

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = profileNameInput.value.trim();
  if (!name) {
    profileNameInput.focus();
    return;
  }
  await avatarReadPromise;
  localProfile = { name, avatar: selectedAvatar };
  localStorage.setItem('squadcaster-name', name);
  localStorage.setItem('squadcaster-avatar', selectedAvatar);
  displayNameInput.value = name;
  profileScreen.hidden = true;
  appShell.hidden = false;
});

createButton.addEventListener('click', () => openPrejoin('create'));
document.getElementById('welcome-create').addEventListener('click', () => openPrejoin('create'));
joinButton.addEventListener('click', () => {
  if (!roomInput.value.trim()) {
    showToast('Paste a Meeting ID first.', true);
    roomInput.focus();
    return;
  }
  openPrejoin('join');
});
document.getElementById('close-prejoin').addEventListener('click', () => prejoinDialog.close());
prejoinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = displayNameInput.value.trim();
  if (!name) {
    displayNameInput.focus();
    return;
  }
  await avatarReadPromise;
  localProfile = { name, avatar: selectedAvatar };
  localStorage.setItem('squadcaster-name', name);
  localStorage.setItem('squadcaster-avatar', selectedAvatar);
  startMeetingButton.disabled = true;
  startMeetingButton.classList.add('is-loading');
  prejoinDialog.close();
  if (meetingIntent === 'create') createRoom();
  else joinRoom();
});

entryPhotoInput.addEventListener('change', () => readProfilePhoto(entryPhotoInput));
profilePhotoInput.addEventListener('change', () => readProfilePhoto(profilePhotoInput));

copyButton.addEventListener('click', copyRoomId);
leaveButton.addEventListener('click', () => leaveMeeting());
changeProfileButton.addEventListener('click', () => {
  if (peer) leaveMeeting(false);
  profileNameInput.value = localProfile.name === 'Guest' ? '' : localProfile.name;
  entryPhotoInput.value = '';
  selectedAvatar = localProfile.avatar;
  appShell.hidden = true;
  profileScreen.hidden = false;
  profileNameInput.focus();
});
document.getElementById('invite-people').addEventListener('click', copyInviteLink);
pendingList.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-decision][data-peer-id]');
  if (!button) return;
  if (button.dataset.decision === 'admit') approvePendingRequest(button.dataset.peerId);
  else if (button.dataset.decision === 'decline') declinePendingRequest(button.dataset.peerId);
});
const toggleParticipants = () => {
  participantPanel.hidden = !participantPanel.hidden;
  if (!participantPanel.hidden) {
    chatPanel.hidden = true;
    boardPanel.hidden = true;
    reactionPicker.hidden = true;
    document.getElementById('open-reactions').setAttribute('aria-expanded', 'false');
  }
  document.getElementById('show-participants').setAttribute('aria-expanded', String(!participantPanel.hidden));
};
document.getElementById('show-participants').addEventListener('click', toggleParticipants);
document.getElementById('participant-count-button').addEventListener('click', toggleParticipants);
document.getElementById('close-participants').addEventListener('click', () => {
  participantPanel.hidden = true;
  document.getElementById('show-participants').setAttribute('aria-expanded', 'false');
});
participantList.addEventListener('click', (event) => {
  const button = event.target.closest('button.rename-participant[data-peer-id]');
  if (button) renameParticipant(button.dataset.peerId);
});

document.getElementById('open-chat').addEventListener('click', () => {
  chatPanel.hidden = !chatPanel.hidden;
  if (!chatPanel.hidden) {
    participantPanel.hidden = true;
    boardPanel.hidden = true;
    reactionPicker.hidden = true;
    document.getElementById('open-reactions').setAttribute('aria-expanded', 'false');
    renderChatHistory();
    chatInput.focus();
  }
});
document.getElementById('close-chat').addEventListener('click', () => { chatPanel.hidden = true; });
chatForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sendChatMessage(chatInput.value);
  chatInput.value = '';
});

document.getElementById('open-board').addEventListener('click', () => {
  boardPanel.hidden = !boardPanel.hidden;
  if (!boardPanel.hidden) {
    participantPanel.hidden = true;
    chatPanel.hidden = true;
    reactionPicker.hidden = true;
    document.getElementById('open-reactions').setAttribute('aria-expanded', 'false');
    boardPanel.classList.toggle('over-share', videoGrid.classList.contains('has-screen-share'));
    boardPanel.classList.toggle('no-camera-share', videoGrid.classList.contains('no-cameras'));
    window.requestAnimationFrame(drawBoard);
  }
});
document.getElementById('close-board').addEventListener('click', () => { boardPanel.hidden = true; });
boardPanel.querySelector('.board-tools').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-board-tool]');
  if (!button) return;
  boardTool = button.dataset.boardTool;
  for (const toolButton of boardPanel.querySelectorAll('button[data-board-tool]')) {
    const selected = toolButton === button;
    toolButton.classList.toggle('is-active', selected);
    toolButton.setAttribute('aria-pressed', String(selected));
  }
});
document.getElementById('clear-board').addEventListener('click', clearSharedBoard);
document.getElementById('open-reactions').addEventListener('click', () => {
  reactionPicker.hidden = !reactionPicker.hidden;
  document.getElementById('open-reactions').setAttribute('aria-expanded', String(!reactionPicker.hidden));
});
reactionPicker.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-reaction]');
  if (!button) return;
  sendReaction(button.dataset.reaction);
  reactionPicker.hidden = true;
  document.getElementById('open-reactions').setAttribute('aria-expanded', 'false');
});

boardCanvas.addEventListener('pointerdown', (event) => {
  if (!peer || !hasMeetingAccess) return;
  const point = boardPoint(event);
  if (boardTool === 'erase') {
    const item = findBoardItemAt(point);
    if (item) deleteBoardItem(item.id);
    return;
  }
  if (boardTool === 'text') {
    const text = window.prompt('Text to add to the shared board');
    if (text && text.trim()) {
      commitBoardItem({ type: 'text', text, x: point.x, y: point.y, color: boardColorInput.value });
    }
    return;
  }
  activeBoardStroke = { type: 'stroke', points: [point], color: boardColorInput.value };
  boardCanvas.setPointerCapture(event.pointerId);
  drawBoard();
});
boardCanvas.addEventListener('pointermove', (event) => {
  if (!activeBoardStroke || activeBoardStroke.points.length >= MAX_BOARD_POINTS) return;
  const point = boardPoint(event);
  const previous = activeBoardStroke.points[activeBoardStroke.points.length - 1];
  if (Math.hypot(point.x - previous.x, point.y - previous.y) > 0.002) {
    activeBoardStroke.points.push(point);
    drawBoard();
  }
});
const finishBoardStroke = () => {
  if (!activeBoardStroke) return;
  if (activeBoardStroke.points.length === 1) activeBoardStroke.points.push(activeBoardStroke.points[0]);
  const item = activeBoardStroke;
  activeBoardStroke = null;
  drawBoard();
  commitBoardItem(item);
};
boardCanvas.addEventListener('pointerup', finishBoardStroke);
boardCanvas.addEventListener('pointercancel', finishBoardStroke);
window.addEventListener('resize', drawBoard);

roomInput.addEventListener('input', () => {
  copyButton.disabled = !peer || !roomInput.value.trim();
});
roomInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !peer) {
    event.preventDefault();
    joinButton.click();
  }
});

micButton.addEventListener('click', async () => {
  if (!localStream) return;
  if (!localStream.getAudioTracks().length) {
    try {
      await acquireTrack('audio');
      document.getElementById('mic-label').textContent = 'Mute';
      micButton.classList.remove('is-off');
    } catch (error) {
      showToast(error.message || 'Unable to turn on your microphone.', true);
    }
    return;
  }
  const enabled = localStream.getAudioTracks().some((track) => track.enabled);
  localStream.getAudioTracks().forEach((track) => { track.enabled = !enabled; });
  document.getElementById('mic-label').textContent = enabled ? 'Unmute' : 'Mute';
  micButton.classList.toggle('is-off', enabled);
});

cameraButton.addEventListener('click', async () => {
  if (!cameraTrack) {
    try {
      await acquireTrack('video');
      document.getElementById('camera-label').textContent = 'Stop video';
      cameraButton.classList.remove('is-off');
      const localTile = getTile(peer.id);
      if (localTile) localTile.classList.add('has-video');
    } catch (error) {
      showToast(error.message || 'Unable to turn on your camera.', true);
    }
    return;
  }
  cameraTrack.enabled = !cameraTrack.enabled;
  const enabled = cameraTrack.enabled;
  document.getElementById('camera-label').textContent = enabled ? 'Stop video' : 'Start video';
  cameraButton.classList.toggle('is-off', !enabled);
  if (!screenTrack) {
    setTileStream(peer.id, outgoingStream());
    announceVideoState();
  }
});

shareButton.addEventListener('click', toggleScreenShare);

const initialRoomId = new URL(window.location.href).searchParams.get('room');
if (initialRoomId) roomInput.value = initialRoomId;
copyButton.disabled = !roomInput.value.trim();

window.addEventListener('beforeunload', () => {
  for (const connection of dataConnections.values()) connection.close();
  for (const call of calls.values()) call.close();
  if (peer) peer.destroy();
  stopLocalMedia();
});
