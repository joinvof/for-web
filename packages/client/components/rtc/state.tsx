import {
  Accessor,
  batch,
  createContext,
  createEffect,
  createSignal,
  JSX,
  on,
  onMount,
  Setter,
  useContext,
} from "solid-js";
import {
  RoomContext,
  TrackReferenceOrPlaceholder,
  useTracks,
} from "solid-livekit-components";

import {
  DisconnectReason,
  LocalTrackPublication,
  Room,
  RoomEvent,
  ScreenShareCaptureOptions,
  ScreenSharePresets,
  Track,
  VideoEncoding,
  VideoPresets,
} from "livekit-client";
import { Channel } from "stoat.js";

import { SoundController, useClient, useSound } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { ModalController, useModals } from "@revolt/modal";
import { useState } from "@revolt/state";
import {
  NoiseSuppresionState,
  ScreenShareQualityName,
  Voice as VoiceSettings,
} from "@revolt/state/stores/Voice";
import { VoiceCallCardContext } from "@revolt/ui/components/features/voice/callCard/VoiceCallCard";

import { Device, useDevice } from "@revolt/common";
import { vofBlockedReason } from "@revolt/state/stores/Draft";
import { InRoom } from "./components/InRoom";
import { RoomAudioManager } from "./components/RoomAudioManager";
import {
  checkStages,
  isLive,
  isStage,
  isStageStaff,
  isStarter,
  onStage,
  refreshStage,
  removedFromStage,
  RemovedPerson,
  runStage,
  setHand,
  setShow,
  StageAction,
  StagePeople,
  stagePeople,
  StageView,
} from "./stage";
import { VoiceProcessor } from "./VoiceProcessor";

type State =
  | "READY"
  | "DISCONNECTED"
  | "CONNECTING"
  | "CONNECTED"
  | "RECONNECTING";

export type VoiceLayout = "fullscreen" | "expanded" | "collapsed" | undefined;

type ScreenShareQuality = Required<
  Pick<ScreenShareCaptureOptions, "contentHint" | "resolution">
> & {
  name: ScreenShareQualityName;
  fullName: string;
  encoding: VideoEncoding;
};

/** Whether there is something to see, rather than just a profile picture */
const hasVideo = (t: TrackReferenceOrPlaceholder) =>
  !!t.publication && !t.publication.isMuted;

class Voice {
  #settings: VoiceSettings;

  channel: Accessor<Channel | undefined>;
  #setChannel: Setter<Channel | undefined>;

  room: Accessor<Room | undefined>;
  #setRoom: Setter<Room | undefined>;

  vidTracks: Accessor<TrackReferenceOrPlaceholder[]>;

  state: Accessor<State>;
  #setState: Setter<State>;

  deafen: Accessor<boolean>;
  microphone: Accessor<boolean>;

  video: Accessor<boolean>;
  #setVideo: Setter<boolean>;

  screenshare: Accessor<boolean>;
  #setScreenshare: Setter<boolean>;

  layout: Accessor<VoiceLayout>;
  #setLayout: Setter<VoiceLayout>;

  focusId: Accessor<string | undefined>;
  #setFocus: Setter<string | undefined>;

  showBar: Accessor<boolean>;
  #setShowBar: Setter<boolean>;

  /** Everyone in the Live Stage, or undefined in any other room */
  stage: Accessor<StagePeople | undefined>;
  #setStage: Setter<StagePeople | undefined>;

  /** What is open next to the Live Stage video */
  stagePanel: Accessor<StageView | undefined>;
  #setStagePanel: Setter<StageView | undefined>;
  /** The panel made the call window bigger, so closing it undoes that */
  private panelEnlarged = false;

  /** The Live Stage I was in when its show ended */
  endedStage: Accessor<string | undefined>;
  #setEndedStage: Setter<string | undefined>;

  /** The stage whose show staff removed me from */
  removedStage: Accessor<string | undefined>;
  #setRemovedStage: Setter<string | undefined>;

  /** For staff: who was removed from the show that's on */
  stageRemoved: Accessor<RemovedPerson[]>;
  #setStageRemoved: Setter<RemovedPerson[]>;

  /** Where the room's messages go while they show next to the video */
  stageChat: Accessor<HTMLElement | undefined>;
  setStageChat: Setter<HTMLElement | undefined>;

  private sound: SoundController;
  private device: Device;
  private auth: () => [string, string];

  private openModal;
  private config;
  private limits;
  private screenShareTracks: Set<string>;
  private voiceProcessor?: VoiceProcessor;

  constructor(
    voiceSettings: VoiceSettings,
    modals: ModalController,
    sound: SoundController,
    device: Device,
    auth: () => [string, string],
  ) {
    this.auth = auth;
    this.#settings = voiceSettings;
    this.sound = sound;
    this.device = device;

    const [channel, setChannel] = createSignal<Channel>();
    this.channel = channel;
    this.#setChannel = setChannel;

    const [room, setRoom] = createSignal<Room>();
    this.room = room;
    this.#setRoom = setRoom;

    this.vidTracks = () => [];

    const [state, setState] = createSignal<State>("READY");
    this.state = state;
    this.#setState = setState;

    this.deafen = () => voiceSettings.deafen;
    const [stage, setStage] = createSignal<StagePeople>();
    this.stage = stage;
    this.#setStage = setStage;

    const [stagePanel, setStagePanel] = createSignal<StageView>();
    this.stagePanel = stagePanel;
    this.#setStagePanel = setStagePanel;

    const [endedStage, setEndedStage] = createSignal<string>();
    this.endedStage = endedStage;
    this.#setEndedStage = setEndedStage;

    const [removedStage, setRemovedStage] = createSignal<string>();
    this.removedStage = removedStage;
    this.#setRemovedStage = setRemovedStage;

    const [stageRemoved, setStageRemoved] = createSignal<RemovedPerson[]>([]);
    this.stageRemoved = stageRemoved;
    this.#setStageRemoved = setStageRemoved;

    const [stageChat, setStageChat] = createSignal<HTMLElement>();
    this.stageChat = stageChat;
    this.setStageChat = setStageChat;

    // On a stage the microphone starts off, whatever it was in other rooms
    this.microphone = () => {
      const people = stage();
      return people
        ? people.me.isMicrophoneEnabled
        : voiceSettings.micOn && !voiceSettings.deafen;
    };

    const [video, setVideo] = createSignal(false);
    this.video = video;
    this.#setVideo = setVideo;

    const [screenshare, setScreenshare] = createSignal(false);
    this.screenshare = screenshare;
    this.#setScreenshare = setScreenshare;

    const [layout, setLayout] = createSignal<VoiceLayout>();
    this.layout = layout;
    this.#setLayout = setLayout;

    const [focus, setFocus] = createSignal<string>();
    this.focusId = focus;
    this.#setFocus = setFocus;

    const [showBar, setShowBar] = createSignal(true);
    this.showBar = showBar;
    this.#setShowBar = setShowBar;

    const inst = useInstance();
    this.config = inst.config;
    this.limits = inst.limits;
    this.openModal = modals.openModal;

    this.screenShareTracks = new Set();

    // Setup settings listeners
    this.settingsListeners();
  }

  // Dynamically set echo cancellation and gain control when the settings are changed
  // These functions are needed to maintain reactivity. Don't ask me why but if you make them not functions it breaks.
  private settingsListeners() {
    const getSettings = () => this.#settings;

    const setEchoCancellation = (echoCancellation: boolean) => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        track.constraints.echoCancellation = echoCancellation;
      }
    };

    const setAutoGainControl = (autoGainControl: boolean) => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        track.constraints.autoGainControl = autoGainControl;
      }
    };

    const setNoiseSuppression = (noiseSuppression: NoiseSuppresionState) => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        if (noiseSuppression === "browser") {
          track.constraints.noiseSuppression = true;
          //@ts-expect-error voiceIsolation is not yet standard, but it supported by livekit and most chromium based browsers, including electron.
          track.constraints.voiceIsolation = true;
        } else {
          track.constraints.noiseSuppression = false;
          //@ts-expect-error voiceIsolation is not yet standard, but it supported by livekit and most chromium based browsers, including electron.
          track.constraints.voiceIsolation = false;
        }
      }
    };

    const restartTrack = () => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        track.restartTrack();
      }
    };

    createEffect(() => {
      setEchoCancellation(getSettings().echoCancellation ?? true);
      setAutoGainControl(getSettings().autoGainControl ?? true);
      setNoiseSuppression(getSettings().noiseSupression ?? "browser");
      restartTrack();
    });
  }

  async connect(channel: Channel, auth?: { url: string; token: string }) {
    this.disconnect();

    this.device.setWakeLocked();

    void checkStages(); // in case it failed when the app opened
    const staged = isStage(channel.id);

    const room = new Room({
      // Many people watch a stage: only send each the video size they show
      adaptiveStream: staged,
      dynacast: staged,
      audioCaptureDefaults: {
        deviceId: this.#settings.preferredAudioInputDevice,
        echoCancellation: this.#settings.echoCancellation,
        noiseSuppression: this.#settings.noiseSupression === "browser",
        autoGainControl: this.#settings.autoGainControl,
        voiceIsolation: this.#settings.noiseSupression === "browser",
      },
      audioOutput: {
        deviceId: this.#settings.preferredAudioOutputDevice,
      },
      videoCaptureDefaults: {
        // TODO: Support higher resolutions based on limits
        resolution: VideoPresets.h720.resolution,
        deviceId: this.#settings.preferredVideoDevice,
      },
      publishDefaults: {
        videoEncoding: VideoPresets.h720.encoding,
        screenShareEncoding: ScreenSharePresets.h720fps30.encoding,
      },
    });

    const tracks = useTracks(
      [
        { source: Track.Source.Camera, withPlaceholder: true },
        { source: Track.Source.ScreenShare, withPlaceholder: false },
      ],
      { room, onlySubscribed: false },
    );
    this.vidTracks = staged
      ? () => {
          this.stage(); // people move on and off without a new track
          return tracks()
            .filter((t) => onStage(t.participant))
            .sort((a, b) => Number(hasVideo(b)) - Number(hasVideo(a)));
        }
      : tracks;

    batch(() => {
      this.#setRoom(room);
      this.#setChannel(channel);
      this.#setEndedStage();
      this.#setRemovedStage();
      this.#setStageRemoved([]);
      this.#setState("CONNECTING");
      this.#setVideo(false);
      this.#setScreenshare(false);
    });

    room.addListener("connected", () => {
      this.#setState("CONNECTED");
      if (staged) this.watchStage(room);
      else if (this.speakingPermission)
        room.localParticipant
          .setMicrophoneEnabled(this.#settings.micOn)
          .then((track) => {
            this.#settings.micOn = track != null;
          });
      for (const p of room.remoteParticipants.values()) {
        const screenShareTrack = p.getTrackPublication(
          Track.Source.ScreenShare,
        );
        if (screenShareTrack) {
          this.screenShareTracks.add(screenShareTrack.trackSid);
        }
      }
      this.sound.playSound("userJoinVoice");
    });

    room.addListener("disconnected", (reason) => {
      if (staged && reason === DisconnectReason.ROOM_DELETED) {
        this.#setEndedStage(channel.id);
        if (this.room() === room) this.disconnect();
      } else if (staged && reason === DisconnectReason.PARTICIPANT_REMOVED) {
        this.#setRemovedStage(channel.id);
        if (this.room() === room) this.disconnect();
      } else this.#setState("DISCONNECTED");
    });

    room.addListener("localTrackPublished", (pub) => {
      if (pub.audioTrack && pub.audioTrack.source === Track.Source.Microphone) {
        if (!pub.audioTrack.getProcessor()) {
          pub.audioTrack?.setProcessor(
            (this.voiceProcessor = new VoiceProcessor(this.#settings)),
          );
        }
      }
    });

    // An audience comes and goes all the time, so a stage stays quiet
    if (!staged) {
      room.addListener("participantConnected", () => {
        this.sound.playSound("userJoinVoice");
      });

      room.addListener("participantDisconnected", () => {
        this.sound.playSound("userLeaveVoice");
      });
    }

    room.addListener("trackPublished", (pub) => {
      if (pub.source === Track.Source.ScreenShare) {
        pub.once("subscribed", (track) => {
          // Play the sound once playback starts, which might be quite a bit after subscription
          // as it starts paused for the screen share settings modal.
          track.once("videoPlaybackStarted", () => {
            this.sound.playSound("streamStart");
            if (track.sid) {
              this.screenShareTracks.add(track.sid);
            }
          });
        });
      }
    });

    room.addListener("trackUnpublished", (unpub) => {
      if (this.screenShareTracks.has(unpub.trackSid)) {
        this.sound.playSound("streamEnd");
        this.screenShareTracks.delete(unpub.trackSid);
      }
    });

    // Gather latency
    const selected = await Promise.any(
      this.config.features.livekit.nodes.map(async (node) => {
        return fetch(node.public_url.replace("wss", "https")).then(() => {
          return node.name;
        });
      }),
    );

    try {
      if (!auth) {
        auth = await channel.joinCall(selected);
      }

      await room.connect(auth.url, auth.token, {
        autoSubscribe: false,
      });
    } catch (err) {
      if (!staged) throw err;
      // Such as a full stage. Leave, so the join button comes back.
      if (this.room() === room) this.disconnect();
      const reason = vofBlockedReason(err);
      this.onErr(reason ? new Error(reason) : err);
    }
  }

  /**
   * Keep up with who is on stage and who has a hand up
   */
  private watchStage(room: Room) {
    const update = () => {
      if (this.room() === room) this.#setStage(stagePeople(room));
    };

    // Changes come in bursts when a show starts, so take them together
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        update();
      }, 100);
    };

    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ParticipantAttributesChanged,
      RoomEvent.ParticipantPermissionsChanged,
      RoomEvent.TrackPublished,
      RoomEvent.TrackUnpublished,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.Reconnected,
    ] as const)
      room.on(event, later);

    let wasUp = onStage(room.localParticipant);
    room.on(RoomEvent.ParticipantAttributesChanged, (_, participant) => {
      if (participant !== room.localParticipant) return;
      const up = onStage(room.localParticipant);
      if (up === wasUp) return;
      wasUp = up;
      this.sound.playSound(up ? "streamStart" : "streamEnd");
      if (!up) this.stopSending(room);
    });

    update();
  }

  /**
   * Switch off the microphone, camera and screen share
   */
  private stopSending(room: Room) {
    for (const { track } of room.localParticipant.trackPublications.values())
      if (track) {
        room.localParticipant.unpublishTrack(track, true).catch(() => {});
        track.stop();
      }
    this.#setVideo(false);
    this.#setScreenshare(false);
  }

  /** Whether the call window covers the room's messages */
  get enlarged() {
    return this.layout() === "expanded" || this.layout() === "fullscreen";
  }

  /**
   * Open the people or the chat next to the Live Stage video
   */
  openStagePanel(view: StageView) {
    batch(() => {
      // The small window has the chat below it, and only fits people on a
      // desktop
      if (
        !this.enlarged &&
        (view === "chat" || this.device.layout() !== "desktop")
      ) {
        this.panelEnlarged = true;
        this.#setLayout("expanded");
      }
      this.#setStagePanel(view);
    });
  }

  closeStagePanel() {
    batch(() => {
      if (this.panelEnlarged && this.layout() === "expanded") this.#setLayout();
      this.panelEnlarged = false;
      this.#setStagePanel();
    });
  }

  /**
   * Keep the panel in step after the person changed the size of the window
   */
  private syncStagePanel() {
    this.panelEnlarged = false;
    if (!this.enlarged) this.#setStagePanel();
    else if (
      this.stage() &&
      !this.stagePanel() &&
      this.device.layout() === "desktop"
    )
      this.#setStagePanel(isStageStaff(this.stage()!.me) ? "people" : "chat");
  }

  /**
   * Raise my hand, or lower it
   */
  async toggleHand() {
    const people = this.stage();
    if (!people) return;
    try {
      await setHand(
        this.auth(),
        this.channel()!.id,
        !people.me.attributes.hand,
      );
    } catch (e) {
      this.onErr(e);
    }
  }

  /**
   * Open the Live Stage, so others can join, and go in
   */
  async startStage(channel: Channel) {
    try {
      await setShow(this.auth(), channel.id, true);
    } catch (e) {
      return this.onErr(e);
    }
    await this.connect(channel);
  }

  /**
   * End the show for everyone
   */
  async endStage() {
    try {
      await setShow(this.auth(), this.channel()!.id, false);
    } catch (e) {
      this.onErr(e);
    }
  }

  /**
   * Leave the call. When nobody else could end the show, ask what to do with it
   */
  hangUp() {
    const people = this.stage();
    const starters = people
      ? [...people.onStage, ...people.hands, ...people.listening].filter(
          isStarter,
        )
      : [];
    if (starters.length === 1 && starters[0] === people!.me)
      this.openModal({ type: "end_stage", leaving: true });
    else this.disconnect();
  }

  askToEndStage() {
    this.openModal({ type: "end_stage" });
  }

  /**
   * My roles changed, so I may be staff now, or not any more
   */
  refreshStage() {
    if (this.stage())
      refreshStage(this.auth(), this.channel()!.id).catch(() => {
        /* joining again does the same */
      });
  }

  /**
   * Bring someone up, move them down, lower their hand, mute them, remove them
   * or let them back in
   */
  async stageAction(action: StageAction, userId: string) {
    try {
      await runStage(this.auth(), action, this.channel()!.id, userId);
      if (action === "remove" || action === "back")
        await this.checkStageRemoved();
    } catch (e) {
      this.onErr(e);
    }
  }

  askToRemove(userId: string, name: string) {
    this.openModal({ type: "remove_from_stage", userId, name });
  }

  /**
   * See who was removed, which only staff may know
   */
  async checkStageRemoved() {
    const channel = this.channel()?.id;
    if (!channel || !this.stage() || !isStageStaff(this.stage()!.me)) return;
    try {
      const removed = await removedFromStage(this.auth(), channel);
      if (this.channel()?.id === channel) this.#setStageRemoved(removed);
    } catch {
      /* asked again soon */
    }
  }

  /** That show is over, so they can join again */
  forgetRemoved() {
    this.#setRemovedStage();
  }

  disconnect() {
    this.device.releaseWakeLock();
    try {
      const room = this.room();
      if (!room) return;

      room.removeAllListeners();
      room.disconnect();

      batch(() => {
        this.#setState("READY");
        this.#setRoom();
        this.#setChannel();
        this.#setLayout();
        this.#setStage();
        this.#setStagePanel();
        this.panelEnlarged = false;
        this.vidTracks = () => [];
      });

      this.screenShareTracks = new Set();

      this.sound.playSound("userLeaveVoice");
    } catch (e) {
      this.onErr(e);
    }
  }

  async toggleDeafen(fromMute?: boolean) {
    try {
      const room = this.room();
      if (!room) throw "invalid state";
      try {
        if (this.stage()) {
          // Never opens the microphone on a stage, unless that was the button
          if (this.canTalk)
            await room.localParticipant.setMicrophoneEnabled(!!fromMute);
        } else {
          await room.localParticipant.setMicrophoneEnabled(
            (this.#settings.micOn || !!fromMute) &&
              !room.localParticipant.isMicrophoneEnabled,
          );
        }
      } catch (e) {
        // A blocked microphone is no reason to keep someone from listening
        this.onDeviceErr("microphone", e);
      }

      this.#settings.deafen = !this.#settings.deafen;
      if (fromMute && !this.stage()) {
        this.#settings.micOn = room.localParticipant.isMicrophoneEnabled;
      }
      if (this.#settings.deafen) {
        this.sound.playSound("deafen");
      } else {
        this.sound.playSound("undeafen");
      }
    } catch (e) {
      this.onErr(e);
    }
  }

  async toggleMute() {
    if (this.#settings.deafen) {
      this.toggleDeafen(true);
      return;
    }
    try {
      const room = this.room();
      if (!room) throw "invalid state";
      await room.localParticipant.setMicrophoneEnabled(
        !room.localParticipant.isMicrophoneEnabled,
      );

      const micOn = room.localParticipant.isMicrophoneEnabled;
      if (!this.stage()) this.#settings.micOn = micOn;

      if (micOn) {
        this.sound.playSound("unmute");
      } else {
        this.sound.playSound("mute");
      }
    } catch (e) {
      this.onDeviceErr("microphone", e);
    }
  }

  async toggleCamera() {
    try {
      const room = this.room();
      if (!room) throw "invalid state";
      await room.localParticipant.setCameraEnabled(
        !room.localParticipant.isCameraEnabled,
      );

      this.#setVideo(room.localParticipant.isCameraEnabled);
    } catch (e) {
      this.onDeviceErr("camera", e);
    }
  }

  /**
   * Get the enabled screen share qualities. "low" will always be enabled.
   * Each screen share quality is checked against the limit if the limit is available on the client.
   *
   * TODO: Translate the fullNames here, I can't figure out how to do it.
   *
   * @param name The name of the screen share quality to get
   * @returns A partial record of ScreenShareQualityName to ScreenShareQuality. Will always contain "low" quality.
   */
  getEnabledScreenShareQualities(): Partial<
    Record<ScreenShareQualityName, ScreenShareQuality>
  > {
    // Always enable low
    const qualities: Partial<
      Record<ScreenShareQualityName, ScreenShareQuality>
    > = {
      low: {
        name: "low",
        resolution: ScreenSharePresets.h720fps30.resolution,
        fullName: `720p 30FPS`,
        contentHint: "motion",
        encoding: ScreenSharePresets.h720fps30.encoding,
      },
    };

    const limit = this.limits().video_resolution;

    // TODO: Add more resolutions to stream from if they're enabled. May tie into premium users in the future?
    if (
      (limit[0] === 0 || limit[0] >= 1920) &&
      (limit[1] === 0 || limit[1] >= 1080)
    ) {
      qualities.high = {
        name: "high",
        resolution: ScreenSharePresets.h1080fps30.resolution,
        fullName: `1080p 30FPS`,
        contentHint: "motion",
        encoding: ScreenSharePresets.h1080fps30.encoding,
      };
      const originalResolution = ScreenSharePresets.original.resolution;
      originalResolution.frameRate = 5;
      originalResolution.aspectRatio = 0;

      const limit = this.limits().video_resolution;
      originalResolution.width = limit[0];
      originalResolution.height = limit[1];
      // If both resolutions are limited, set aspect ratio
      if (originalResolution.height !== 0 && originalResolution.width !== 0) {
        originalResolution.aspectRatio =
          originalResolution.width / originalResolution.height;
      }

      qualities.text = {
        name: "text",
        resolution: originalResolution,
        fullName: `Source 5FPS`,
        contentHint: "text",
        encoding: ScreenSharePresets.original.encoding,
      };
    }

    return qualities;
  }

  async toggleScreenshare() {
    const room = this.room();
    if (!room) throw "invalid state";

    if (this.screenshare()) {
      await room.localParticipant.setScreenShareEnabled(false);

      this.#setScreenshare(room.localParticipant.isScreenShareEnabled);

      this.sound.playSound("streamEnd");
    } else {
      // Exit fullscreen before starting a screen share (screen picker cannot show in fullscreen)
      if (document.fullscreenElement) document.exitFullscreen();
      const qualities = this.getEnabledScreenShareQualities();
      let screenPickerQualityName: ScreenShareQualityName | undefined;
      let screenPickerAudio: boolean | undefined;

      // Register the modal on screen picker handler if it exists
      if (window.native && window.native.onceScreenPicker) {
        window.native.onceScreenPicker((sources) => {
          this.openModal({
            type: "screen_share_picker",
            onCancel: () => {
              window.native.screenPickerCallback(-1, false);
            },
            callback: (
              idx: number,
              qualityName: ScreenShareQualityName,
              audio: boolean,
            ) => {
              window.native.screenPickerCallback(idx, audio);
              screenPickerQualityName = qualityName;
              screenPickerAudio = audio;
            },
            sources: sources,
            qualities: Object.keys(qualities).map((k) => {
              const v = qualities[k as ScreenShareQualityName]!;
              return { name: k, fullName: v.fullName };
            }),
          });
        });
      }

      try {
        const chosenQuality =
          this.getEnabledScreenShareQualities()[
            this.#settings.screenShareQuality || "low"
          ];
        const localTrack = await room.localParticipant.setScreenShareEnabled(
          true,
          {
            resolution: chosenQuality?.resolution,
            audio: {
              autoGainControl: false,
              echoCancellation: false,
              noiseSuppression: false,
              voiceIsolation: false,
              restrictOwnAudio: true,
            },
          },
          { screenShareEncoding: chosenQuality?.encoding },
        );

        const screenAudioTrack = room.localParticipant.getTrackPublication(
          Track.Source.ScreenShareAudio,
        );

        this.#setScreenshare(room.localParticipant.isScreenShareEnabled);

        if (localTrack) {
          // This event is only fired if the screen share is ended by closing the window being streamed.
          // This catches the ending and disables screen sharing on our side. If this weren't here,
          // livekit would still share stream audio after closing the window being streamed.
          localTrack.on("ended", () => {
            this.toggleScreenshare();
            const oldAudioTrack = room.localParticipant.getTrackPublication(
              Track.Source.ScreenShareAudio,
            );
            if (oldAudioTrack && oldAudioTrack.track) {
              room.localParticipant.unpublishTrack(oldAudioTrack.track);
            }
          });

          const callback = async (
            qualityName: ScreenShareQualityName,
            audio: boolean,
          ) => {
            const quality = qualities[qualityName] || qualities.low!;

            if (localTrack.videoTrack) {
              await localTrack.videoTrack.applyScreenShareConstraints(
                {
                  resolution: {
                    frameRate: quality.resolution.frameRate,
                    width: quality.resolution.width,
                    height: quality.resolution.height,
                  },
                  contentHint: quality.contentHint,
                },
                quality.encoding,
              );
              if (!audio && screenAudioTrack?.track) {
                room.localParticipant.unpublishTrack(screenAudioTrack.track);
              }
              this.sound.playSound("streamStart");
            }
          };

          if (screenPickerQualityName) {
            callback(
              screenPickerQualityName || "low",
              screenPickerAudio || false,
            );
          } else if (this.#settings.screenShareQualityAsk) {
            if (Object.keys(qualities).length > 1) {
              localTrack.pauseUpstream();
              screenAudioTrack?.pauseUpstream();
              this.openModal({
                onCancel: async () => {
                  await room.localParticipant.setScreenShareEnabled(false);
                  this.#setScreenshare(
                    room.localParticipant.isScreenShareEnabled,
                  );
                },
                type: "screen_share_settings",
                trackReference: {
                  participant: room.localParticipant,
                  publication: localTrack,
                  source: Track.Source.ScreenShare,
                },
                qualities: Object.keys(qualities).map((k) => {
                  const v = qualities[k as ScreenShareQualityName]!;
                  return { name: k, fullName: v.fullName };
                }),
                audio: !!screenAudioTrack,
                callback: async (qualityName, audio) => {
                  callback(qualityName, audio);
                  localTrack.resumeUpstream();
                  if (audio) {
                    screenAudioTrack?.resumeUpstream();
                  }
                },
              });
            } else {
              callback(
                this.#settings.screenShareQuality || "low",
                this.#settings.screenShareAudio,
              );
            }
          }
        }
      } catch (e) {
        this.onErr(e);
      }
    }
  }

  resetLayout() {
    batch(() => {
      this.#setLayout();
      this.syncStagePanel();
    });
  }

  toggleLayout(type: VoiceLayout) {
    batch(() => {
      this.#setLayout((l) => (l === type ? undefined : type));
      this.syncStagePanel();
    });
  }

  trackId(t: TrackReferenceOrPlaceholder) {
    return `${t.source}_${t.participant.sid}`;
  }

  toggleFocus(t?: TrackReferenceOrPlaceholder) {
    const id = t ? this.trackId(t) : undefined;
    this.#setFocus(
      this.focusId() === id || this.vidTracks().length < 2 ? undefined : id,
    );
  }

  isFocus(t: TrackReferenceOrPlaceholder) {
    return this.trackId(t) === this.focusId();
  }

  focusTrack() {
    const id = this.focusId();
    return id
      ? this.vidTracks().find((t) => this.trackId(t) === id)
      : undefined;
  }

  toggleShowBar() {
    this.#setShowBar((s) => !s);
  }

  getConnectedUser(userId: string) {
    return this.room()?.getParticipantByIdentity(userId);
  }

  showCard(channel: Channel) {
    return (
      channel.isVoice &&
      (this.channel()?.id === channel.id ||
        channel.type === "TextChannel" ||
        !!channel.voiceParticipants.size)
    );
  }

  getMicrophoneTrack(): LocalTrackPublication | undefined {
    const track = this.room()?.localParticipant.getTrackPublication(
      Track.Source.Microphone,
    );
    return track;
  }

  get listenPermission() {
    return !!this.channel()?.havePermission("Listen");
  }

  get speakingPermission() {
    return !!this.channel()?.havePermission("Speak");
  }

  /** Whether I may talk here: on a stage, only while I'm up there */
  get canTalk() {
    const people = this.stage();
    return people ? onStage(people.me) : this.speakingPermission;
  }

  /**
   * The browser wouldn't give us the microphone or camera. Say what to do about
   * it, or the button seems to do nothing.
   */
  private onDeviceErr(device: "microphone" | "camera", e: unknown) {
    const problem = (
      {
        NotAllowedError: "blocked",
        NotFoundError: "missing",
        NotReadableError: "busy",
      } as const
    )[(e as Error)?.name];
    if (problem) this.openModal({ type: "device_problem", device, problem });
    else this.onErr(e);
  }

  private onErr(e: unknown) {
    if ((e as Error).name !== "NotAllowedError")
      this.openModal({ type: "error2", error: e });
  }
}

const voiceContext = createContext<Voice>(null as unknown as Voice);

/**
 * Mount global voice context and room audio manager
 */
export function VoiceContext(props: { children: JSX.Element }) {
  const state = useState();
  const modals = useModals();
  const sound = useSound();
  const device = useDevice();
  const client = useClient();
  const voice = new Voice(
    state.voice,
    modals,
    sound,
    device,
    () => client().authenticationHeader as [string, string],
  );

  onMount(checkStages);

  createEffect(() => {
    const removed = voice.removedStage();
    if (removed && !isLive(removed)) voice.forgetRemoved();
  });

  createEffect(
    on(
      () => [
        voice.channel()?.id,
        voice.channel()?.server?.member?.roles.join(),
      ],
      ([channel, roles], previous) => {
        if (channel && previous?.[0] === channel && previous[1] !== roles)
          voice.refreshStage();
      },
    ),
  );

  return (
    <voiceContext.Provider value={voice}>
      <RoomContext.Provider value={voice.room}>
        <VoiceCallCardContext>{props.children}</VoiceCallCardContext>
        <InRoom>
          <RoomAudioManager />
        </InRoom>
      </RoomContext.Provider>
    </voiceContext.Provider>
  );
}

export const useVoice = () => useContext(voiceContext);
