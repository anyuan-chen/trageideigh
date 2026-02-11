import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

const DEFAULT_COLOR = '#d93900';

export const Splash = () => {
  const [color, setColor] = useState(DEFAULT_COLOR);

  useEffect(() => {
    fetch('/api/theme')
      .then((r) => r.json())
      .then((t) => { if (t.primaryColor) setColor(t.primaryColor); })
      .catch(() => {});
  }, []);

  return (
    <div className="flex relative flex-col justify-center items-center min-h-screen gap-5">
      <div className="flex flex-col items-center gap-1">
        <h1 className="text-4xl font-bold text-gray-900" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-1.5px' }}>
          trage<span style={{ color }}>d</span>eigh
        </h1>
        <p className="text-sm text-gray-500">A phonetic puzzle game</p>
      </div>

      <div className="bg-gray-50 rounded-2xl px-6 py-4 max-w-[280px] text-center">
        <p className="text-sm text-gray-600 leading-relaxed">
          Decode phonetic clues inspired by this community. Can you figure out
          what they <em>really</em> say?
        </p>
      </div>

      <button
        className="flex items-center justify-center text-white w-auto h-12 rounded-full cursor-pointer transition-colors px-8 font-semibold text-lg"
        style={{ backgroundColor: color }}
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        Play
      </button>
    </div>
  );
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Splash />
    </StrictMode>
  );
}
