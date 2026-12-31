import React from 'react';
import { useUiAssets } from './UiAssetsContext';

interface IconProps {
  size?: number;
  className?: string;
}

const INK = 'var(--border-ink, #2d1b45)';

interface SpriteIconProps {
  name: string;
  size: number;
  className?: string;
  fallback: React.ReactNode;
}

const SpriteIcon: React.FC<SpriteIconProps> = ({ name, size, className, fallback }) => {
  const { uiIcons } = useUiAssets();
  const src = uiIcons[name];
  if (!src) return <>{fallback}</>;
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={className ? `ui-sprite-icon ${className}` : 'ui-sprite-icon'}
      style={{ width: size, height: size }}
    />
  );
};

export const IconAiraLogo: React.FC<IconProps> = ({ size = 28, className }) => (
  <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path d="M8 14L12 5L18 11L24 5L28 14L27 25C27 28.5 23 31 18 31C13 31 9 28.5 9 25L8 14Z" fill="#FFF0F7" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
    <path d="M12.5 11.5L13.2 8.2L16.2 10.6Z" fill="#FF9EC6" />
    <path d="M23.5 11.5L22.8 8.2L19.8 10.6Z" fill="#FF9EC6" />
    <ellipse cx="14.5" cy="21" rx="2" ry="2.5" fill="#9B5DE5" />
    <ellipse cx="21.5" cy="21" rx="2" ry="2.5" fill="#9B5DE5" />
    <circle cx="15" cy="20" r="0.8" fill="#FFFFFF" />
    <circle cx="22" cy="20" r="0.8" fill="#FFFFFF" />
    <ellipse cx="12" cy="24" rx="2.2" ry="1.1" fill="#FF9EC6" opacity="0.7" />
    <ellipse cx="24" cy="24" rx="2.2" ry="1.1" fill="#FF9EC6" opacity="0.7" />
    <path d="M16 25C17 26.2 19 26.2 20 25" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const IconOutfitVrm: React.FC<IconProps> = ({ size = 34, className }) => (
  <SpriteIcon
    name="outfit"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#FFE6F3" stroke={INK} strokeWidth="2.2" />
        <path d="M20 9C21.5 9 22.5 10 22.5 11.2C22.5 12.2 21.6 13 20 13.5V15" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <path d="M14 15.5L20 13.8L26 15.5L29 21L25.5 22.2L24 19.8L26.2 29.5H13.8L16 19.8L14.5 22.2L11 21L14 15.5Z" fill="#FF99C8" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <path d="M16 19.5C18.5 21 21.5 21 24 19.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="28" cy="11" r="2.2" fill="#FFE066" stroke={INK} strokeWidth="1.3" />
      </svg>
    }
  />
);

export const IconAiraFi: React.FC<IconProps> = ({ size = 34, className }) => (
  <SpriteIcon
    name="airafi"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#E8D8FF" stroke={INK} strokeWidth="2.2" />
        <rect x="8.5" y="14.5" width="23" height="14" rx="6.5" fill="#B695F8" stroke={INK} strokeWidth="2" />
        <path d="M14.5 18.8V24.2M11.8 21.5H17.2" stroke="#FFFDF9" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="25" cy="20" r="1.7" fill="#FFE066" stroke={INK} strokeWidth="1.1" />
        <circle cx="27.8" cy="22.8" r="1.7" fill="#FF8AB8" stroke={INK} strokeWidth="1.1" />
      </svg>
    }
  />
);

export const IconCharacter: React.FC<IconProps> = ({ size = 34, className }) => (
  <SpriteIcon
    name="character"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#DCF4FF" stroke={INK} strokeWidth="2.2" />
        <circle cx="20" cy="21" r="9.5" fill="#FFF2E6" stroke={INK} strokeWidth="2" />
        <circle cx="16.5" cy="21.5" r="1.4" fill={INK} />
        <circle cx="23.5" cy="21.5" r="1.4" fill={INK} />
        <path d="M17.5 25C18.5 26 21.5 26 22.5 25" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    }
  />
);

export const IconMiniPet: React.FC<IconProps> = ({ size = 34, className }) => (
  <SpriteIcon
    name="mini"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#FFF0C8" stroke={INK} strokeWidth="2.2" />
        <rect x="9.5" y="12" width="18" height="13.5" rx="3.5" fill="#9BD7FF" stroke={INK} strokeWidth="2" />
        <rect x="19" y="19.5" width="12.5" height="9.5" rx="3" fill="#FF9AC6" stroke={INK} strokeWidth="2" />
      </svg>
    }
  />
);

export const IconSettings: React.FC<IconProps> = ({ size = 34, className }) => (
  <SpriteIcon
    name="settings"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#E9F9E6" stroke={INK} strokeWidth="2.2" />
        <circle cx="20" cy="21.3" r="4.3" fill="#FFFDF7" stroke={INK} strokeWidth="2" />
      </svg>
    }
  />
);

export const IconChatBubble: React.FC<IconProps> = ({ size = 34, className }) => (
  <SpriteIcon
    name="chat"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#FDE2EF" stroke={INK} strokeWidth="2.2" />
        <path d="M10.5 17.5C10.5 13.5 14.7 11 20 11C25.3 11 29.5 13.5 29.5 17.5C29.5 21.5 25.3 24.5 20 24.5C18.5 24.5 17 24.3 15.8 23.8L11.5 26.8L12.6 22.2C11.3 20.9 10.5 19.3 10.5 17.5Z" fill="#FFFFFF" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconScreenVision: React.FC<{ size?: number; active?: boolean; className?: string }> = ({
  size = 18,
  active = false,
  className,
}) => (
  <SpriteIcon
    name="vision"
    size={size}
    className={`${active ? 'vision-sprite-active' : 'vision-sprite-idle'}${className ? ` ${className}` : ''}`}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M2.5 12C4.6 7.8 8 6 12 6C16 6 19.4 7.8 21.5 12C19.4 16.2 16 18 12 18C8 18 4.6 16.2 2.5 12Z" fill={active ? '#9DF0C4' : '#FFFFFF'} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="3.4" fill={active ? '#148A55' : '#9E8BB8'} stroke={INK} strokeWidth="1.4" />
      </svg>
    }
  />
);

export const IconSticker: React.FC<IconProps> = ({ size = 16, className }) => (
  <SpriteIcon
    name="sticker"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 6.5C5 5.1 6.1 4 7.5 4H16.5C17.9 4 19 5.1 19 6.5V14L14 19H7.5C6.1 19 5 17.9 5 16.5V6.5Z" fill="#FFE08A" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconPhoto: React.FC<IconProps> = ({ size = 16, className }) => (
  <SpriteIcon
    name="photo"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="5" width="17" height="14" rx="3.5" fill="#B6E5FF" stroke={INK} strokeWidth="1.9" />
      </svg>
    }
  />
);

export const IconCamera: React.FC<IconProps> = ({ size = 16, className }) => (
  <SpriteIcon
    name="camera"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 8.5C4 7.4 4.9 6.5 6 6.5H8L9.5 4.5H14.5L16 6.5H18C19.1 6.5 20 7.4 20 8.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V8.5Z" fill="#FFD1E6" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
        <circle cx="12" cy="13" r="3.6" fill="#FFFFFF" stroke={INK} strokeWidth="1.8" />
      </svg>
    }
  />
);

export const IconPhoneMic: React.FC<{ size?: number; active?: boolean; variant?: 'phone' | 'mic'; className?: string }> = ({
  size = 16,
  active = false,
  variant = 'mic',
  className,
}) => (
  <SpriteIcon
    name={variant === 'phone' ? 'phone' : 'mic'}
    size={size}
    className={`${active ? 'mic-sprite-active' : ''}${className ? ` ${className}` : ''}`.trim() || undefined}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="9" y="3.5" width="6" height="10.5" rx="3" fill={active ? '#FF758F' : '#C8B2FF'} stroke={INK} strokeWidth="1.9" />
        <path d="M5.5 11.5C5.5 15.1 8.4 18 12 18C15.6 18 18.5 15.1 18.5 11.5" stroke={INK} strokeWidth="1.9" strokeLinecap="round" />
        <path d="M12 18V21M9 21H15" stroke={INK} strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    }
  />
);

export const IconStreakFlame: React.FC<IconProps> = ({ size = 18, className }) => (
  <SpriteIcon
    name="streak"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12.5 2.5C13 6.2 10.5 7.8 9.2 9.8C8.3 11.2 8.2 12.6 8.6 13.8C7.6 13.1 7 12 6.8 10.6C5 12.2 4.5 14.5 5 16.5C5.8 19.7 8.7 21.8 12 21.8C16 21.8 19 18.7 19 14.8C19 10.6 16.2 6.2 12.5 2.5Z" fill="#FF86B3" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconBondHeart: React.FC<IconProps> = ({ size = 18, className }) => (
  <SpriteIcon
    name="bond"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 20.2C12 20.2 3.8 15 3.8 9.2C3.8 6.4 6 4.4 8.5 4.4C10.2 4.4 11.4 5.3 12 6.5C12.6 5.3 13.8 4.4 15.5 4.4C18 4.4 20.2 6.4 20.2 9.2C20.2 15 12 20.2 12 20.2Z" fill="#FF85B3" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconHome: React.FC<IconProps> = ({ size = 22, className }) => (
  <SpriteIcon
    name="home"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 11L12 4L20 11V19.5C20 20.3 19.3 21 18.5 21H5.5C4.7 21 4 20.3 4 19.5V11Z" fill="#FFF0F7" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <rect x="9.5" y="13.5" width="5" height="7.5" rx="1.5" fill="#FFE082" stroke={INK} strokeWidth="1.6" />
      </svg>
    }
  />
);

export const IconSend: React.FC<IconProps> = ({ size = 22, className }) => (
  <SpriteIcon
    name="send"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3.5 11.5L20.5 4L15.5 20L11.5 13.5L3.5 11.5Z" fill="#FFFFFF" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconStop: React.FC<IconProps> = ({ size = 18, className }) => (
  <SpriteIcon
    name="stop"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="5" y="5" width="14" height="14" rx="3.5" fill="#FFFFFF" stroke={INK} strokeWidth="2" />
      </svg>
    }
  />
);

export const IconMusic: React.FC<IconProps> = ({ size = 22, className }) => (
  <SpriteIcon
    name="music"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M9 17.5V6.5L19 4.5V15.5" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="7" cy="17.5" r="2.5" fill="#FF99C8" stroke={INK} strokeWidth="1.8" />
        <circle cx="17" cy="15.5" r="2.5" fill="#FFE066" stroke={INK} strokeWidth="1.8" />
      </svg>
    }
  />
);

export const IconView: React.FC<IconProps> = ({ size = 24, className }) => (
  <SpriteIcon
    name="view"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 9V6.5a2 2 0 0 1 2-2H9M15 4.5h2.5a2 2 0 0 1 2 2V9M19.5 15v2.5a2 2 0 0 1-2 2H15M9 19.5H6.5a2 2 0 0 1-2-2V15" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <rect x="8" y="8" width="8" height="8" rx="2.4" fill="#CBE5FF" stroke={INK} strokeWidth="2" />
      </svg>
    }
  />
);

export const IconTimer: React.FC<IconProps> = ({ size = 18, className }) => (
  <SpriteIcon
    name="timer"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="13.2" r="7.2" fill="#FFE9B5" stroke={INK} strokeWidth="2" />
        <path d="M9.4 3.5h5.2M12 3.5v2.3M12 9.6v3.8l2.7 1.5" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconPause: React.FC<IconProps> = ({ size = 14, className }) => (
  <SpriteIcon
    name="pause"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="6.6" y="5" width="3.8" height="14" rx="1.5" fill={INK} />
        <rect x="13.6" y="5" width="3.8" height="14" rx="1.5" fill={INK} />
      </svg>
    }
  />
);

export const IconPlay: React.FC<IconProps> = ({ size = 14, className }) => (
  <SpriteIcon
    name="play"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7.5 5.4 18.6 12 7.5 18.6V5.4Z" fill="#5BD1A0" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      </svg>
    }
  />
);

export const IconReset: React.FC<IconProps> = ({ size = 14, className }) => (
  <SpriteIcon
    name="reset"
    size={size}
    className={className}
    fallback={
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5.6 12a6.4 6.4 0 1 1 2 4.6M5.6 12V7.6M5.6 12h4.2" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    }
  />
);
