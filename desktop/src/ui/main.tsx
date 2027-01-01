// 第一次打开时的表单，和一行字。正式的页面在后面的任务里做，这里先不管样子
import {useEffect, useState} from 'react';
import type {SubmitEvent} from 'react';
import {createRoot} from 'react-dom/client';
import type {Ki} from '../app/channel.ts';

declare global {
  interface Window {
    ki: Ki;
  }
}

type Settings = {ready: boolean; name: string | null};

function FirstRun({known, onReady}: {known: string; onReady(): void}) {
  const [name, setName] = useState(known);
  const [seen, setSeen] = useState(false);
  const [problem, setProblem] = useState('');

  async function begin(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const reply = await window.ki.local('setUp', {name, notice_seen: seen});
    if (reply.ok) onReady();
    else setProblem(reply.error.message);
  }

  return (
    <form onSubmit={begin}>
      <h1>第一次使用</h1>
      <p><label>你的名字 <input value={name} maxLength={40} onChange={event => setName(event.target.value)} /></label></p>
      <h2>哪些内容会发给 OpenAI</h2>
      <p>你和 GPT 的对话、它读到的资料页、前面步骤的成果，都会发过去。标了“不给 GPT 看”的不会发。</p>
      <p><label><input type="checkbox" checked={seen} onChange={event => setSeen(event.target.checked)} /> 我知道了</label></p>
      <p role="alert">{problem}</p>
      <button disabled={!name.trim() || !seen}>开始使用</button>
    </form>
  );
}

function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [problem, setProblem] = useState('');

  async function load(): Promise<void> {
    const reply = await window.ki.local('getSettings', {});
    if (reply.ok) setSettings(reply.value as Settings);
    else setProblem(reply.error.message);
  }
  useEffect(() => { void load(); }, []);

  if (problem) return <p role="alert">{problem}</p>;
  if (!settings) return null;
  if (!settings.ready) return <FirstRun known={settings.name ?? ''} onReady={load} />;
  return <p>{settings.name}，你好。项目页面还没有做好。</p>;
}

createRoot(document.getElementById('root')!).render(<App />);
