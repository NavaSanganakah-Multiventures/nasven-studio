import React, { useEffect, useRef, useState } from 'react';
import { Mic, Volume2, Square } from 'lucide-react';
import { voicePrompt } from '../lib/voice.js';

export default function VoiceBar({ busy, input, setInput, submit, report, skills, agent }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const nativeSpeech = navigator.userAgent.includes('NasvenAndroid/1');
  const synth = window.speechSynthesis;
  const draft = useRef(input);
  draft.current = input;
  const mic = useRef(null);
  const spoken = useRef(report);
  const activeSpeech = useRef(null);
  const nativeResult = useRef(null);
  const [lang, language] = useState('hi-IN');
  const [skill, selectSkill] = useState('');
  const [auto, handsFree] = useState(false);
  const [audio, readBack] = useState(false);
  const [listening, listen] = useState(false);
  const [speaking, speak] = useState(false);
  const [notice, show] = useState('');
  const enabled = (skills || []).filter(s => s.enabled !== false);

  function cancel() {
    const current = mic.current;
    mic.current = null;
    nativeResult.current = null;
    current?.abort();
    listen(false);
  }
  function acceptText(text) {
    if (!text) return;
    const prompt = voicePrompt(text, enabled.some(s => s.name === skill) ? skill : '');
    if (auto && !input.trim() && !draft.current.trim() && submit(prompt) !== false) return;
    setInput(old => [old.trim(), prompt].filter(Boolean).join(' '));
  }
  function play(text) {
    if (!synth || !text) return;
    activeSpeech.current = null;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    activeSpeech.current = utterance;
    utterance.onend = () => { if (activeSpeech.current === utterance) { activeSpeech.current = null; speak(false); } };
    utterance.onerror = e => {
      if (activeSpeech.current !== utterance) return;
      activeSpeech.current = null;
      speak(false);
      if (!['canceled', 'interrupted'].includes(e.error)) show('Audio unavailable. Read the report in chat.');
    };
    speak(true);
    synth.speak(utterance);
  }
  useEffect(() => () => {
    cancel();
    activeSpeech.current = null;
    synth?.cancel();
  }, []);
  useEffect(() => {
    const onNativeSpeech = e => {
      if (e.origin && e.origin !== window.location.origin) return;
      let message;
      try { message = JSON.parse(e.data); } catch { return; }
      if (message?.type === 'nasven:native-speech') nativeResult.current?.(message);
    };
    window.addEventListener('message', onNativeSpeech);
    return () => window.removeEventListener('message', onNativeSpeech);
  }, []);
  useEffect(() => { if (busy) cancel(); }, [busy]);
  useEffect(() => {
    if (report === spoken.current) return;
    spoken.current = report;
    if (audio) play(report?.text);
  }, [report]);

  function start() {
    activeSpeech.current = null;
    synth?.cancel();
    speak(false);
    show('');
    if (nativeSpeech) {
      const r = { abort() {} };
      mic.current = r;
      nativeResult.current = ({ text, error }) => {
        if (mic.current !== r) return;
        cancel();
        if (error && error !== 'cancelled') show(error === 'not-allowed'
          ? 'Microphone denied. Tap Speak again or allow it in Android app settings.'
          : 'Android speech input unavailable. Try keyboard dictation.');
        else acceptText(String(text || '').trim());
      };
      listen(true);
      try { window.location.href = `nasven-speech://start?lang=${encodeURIComponent(lang)}`; }
      catch { cancel(); show('Could not open Android speech input.'); }
      return;
    }
    try {
      const r = new Recognition();
      mic.current = r;
      r.lang = lang;
      r.continuous = false;
      r.interimResults = false;
      r.onresult = e => {
        if (mic.current !== r) return;
        const text = e.results[0][0].transcript.trim();
        cancel();
        acceptText(text);
      };
      r.onerror = e => {
        if (mic.current === r) show('Microphone: ' + e.error + '. Check permissions or type instead.');
      };
      r.onend = () => { if (mic.current === r) { mic.current = null; listen(false); } };
      listen(true);
      r.start();
    } catch {
      cancel();
      show('Could not start voice input. Check microphone access.');
    }
  }
  return <div className="voice-bar">
    <button type="button" className="pill pill-btn" disabled={busy || (!Recognition && !nativeSpeech)}
      onClick={listening ? cancel : start} aria-pressed={listening}>
      {listening ? <Square size={13}/> : <Mic size={13}/>} {listening ? 'Cancel listening' : 'Speak'}
    </button>
    <select aria-label="Speech language" className="pill pill-btn" disabled={listening} value={lang} onChange={e => language(e.target.value)}>
      <option value="hi-IN">हिन्दी</option><option value="en-IN">English</option>
    </select>
    {enabled.length > 0 && agent === 'builtin' && <select className="pill pill-btn" aria-label="Voice skill" value={skill} disabled={listening} onChange={e => selectSkill(e.target.value)}>
      <option value="">Auto skill</option>{enabled.map(s => <option key={s.name} value={s.name}>@{s.name}</option>)}
    </select>}
    {(Recognition || nativeSpeech) && <label><input type="checkbox" disabled={listening} checked={auto} onChange={e => { handsFree(e.target.checked); if (e.target.checked && synth) readBack(true); }}/> Auto-send</label>}
    {synth && <label><input type="checkbox" checked={audio} onChange={e => { readBack(e.target.checked); if (e.target.checked) play(report?.text); else { synth.cancel(); speak(false); } }}/> Speak reports</label>}
    {synth && (speaking || report?.text) && <button type="button" className="pill pill-btn" disabled={listening}
      onClick={() => { if (speaking) { synth.cancel(); speak(false); } else play(report.text); }}>
      <Volume2 size={13}/> {speaking ? 'Stop audio' : 'Replay'}
    </button>}
    <small role="status">{notice || (!(Recognition || nativeSpeech) ? 'Voice input unavailable in this browser.' : listening ? 'Listening…' : auto && !input.trim() ? 'Sends after a pause.' : 'Review before sending.')} {(Recognition || nativeSpeech) && 'Speech may use online services.'}</small>
  </div>;
}
