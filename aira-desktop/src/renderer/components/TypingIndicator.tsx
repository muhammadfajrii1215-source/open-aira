import React from 'react';
import type { TypingIndicatorStyle } from '../../shared/types';

interface Props {
  style: TypingIndicatorStyle;
}

export const TypingIndicator: React.FC<Props> = ({ style }) => {
  if (style === 'pen') {
    return (
      <span className="typing-ind typing-pen" aria-label="Aira sedang menulis">
        <span className="pen-emoji" aria-hidden="true">✒️</span>
        <span className="pen-caret" />
        <span className="pen-dot" />
        <span className="pen-dot" />
      </span>
    );
  }

  if (style === 'ink') {
    return (
      <span className="typing-ind typing-ink" aria-label="Aira sedang menulis">
        <span className="ink-drop d1" />
        <span className="ink-drop d2" />
        <span className="ink-drop d3" />
      </span>
    );
  }

  if (style === 'heart') {
    return (
      <span className="typing-ind typing-heart" aria-label="Aira sedang menulis">
        <span className="heart-pip h1" aria-hidden="true">💗</span>
        <span className="heart-pip h2" aria-hidden="true">💕</span>
        <span className="heart-pip h3" aria-hidden="true">💗</span>
      </span>
    );
  }

  return (
    <span className="typing-dots" aria-label="Aira sedang merespons">
      <span />
      <span />
      <span />
    </span>
  );
};
