import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import type { ExpressionName, QualityTier } from '../../shared/types';
import { AiraVrmEngine, type ScreenBounds } from './vrmEngine';

export interface VrmStageHandle {
  setSitting: (sit: boolean) => void;
  setCameraPreset: (preset: 'half' | 'full' | 'closeup' | 'game') => void;
  setDanceMode: (enabled: boolean) => void;
  resetPosition: () => void;
}

interface Props {
  vrmUrl: string;
  vrmaUrls: Record<string, string>;
  overlayImageUrls: Record<string, string>;
  emotion: { expression: ExpressionName; action: string; nonce: number } | null;
  overlayMode: boolean;
  interactiveEnabled: boolean;
  ghostFade: boolean;
  fpsCap: 30 | 60;
  qualityTier: QualityTier;
  cursorLookAt: boolean;
  autoBlink: boolean;
  petWanderEnabled: boolean;
  bondLevel: number;
  onPetReaction: (text: string, expression: ExpressionName) => void;
  onSitStateChange: (sitting: boolean) => void;
  onBoundsUpdate: (bounds: ScreenBounds | null) => void;
  onHeadpatCursorChange?: (mode: 'none' | 'hover' | 'pat' | 'grab') => void;
  onHeadpatXp?: () => void;
  onLoadStateChange?: (loading: boolean) => void;
}

const VrmStageInner = forwardRef<VrmStageHandle, Props>(
  (
    {
      vrmUrl,
      vrmaUrls,
      overlayImageUrls,
      emotion,
      overlayMode,
      interactiveEnabled,
      ghostFade,
      fpsCap,
      qualityTier,
      cursorLookAt,
      autoBlink,
      petWanderEnabled,
      bondLevel,
      onPetReaction,
      onSitStateChange,
      onBoundsUpdate,
      onHeadpatCursorChange,
      onHeadpatXp,
      onLoadStateChange,
    },
    ref
  ) => {
    const wrapRef = useRef<HTMLDivElement>(null);
    const engineRef = useRef<AiraVrmEngine | null>(null);

    useImperativeHandle(ref, () => ({
      setSitting: (sit) => void engineRef.current?.setSitting(sit),
      setCameraPreset: (preset) => engineRef.current?.setCameraPreset(preset),
      setDanceMode: (enabled) => engineRef.current?.setDanceMode(enabled),
      resetPosition: () => engineRef.current?.resetPosition(),
    }));

    useEffect(() => {
      if (!wrapRef.current) return;
      const engine = new AiraVrmEngine(wrapRef.current);
      engineRef.current = engine;
      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    }, []);

    useEffect(() => {
      if (!engineRef.current) return;
      engineRef.current.onPetReaction = onPetReaction;
      engineRef.current.onSitStateChange = onSitStateChange;
      engineRef.current.onBoundsUpdate = onBoundsUpdate;
      engineRef.current.onHeadpatCursorChange = (mode) => {
        const el = wrapRef.current;
        if (el) {
          el.classList.toggle('headpat-hover', mode === 'hover');
          el.classList.toggle('headpat-active', mode === 'pat');
          el.classList.toggle('grab-active', mode === 'grab');
        }
        onHeadpatCursorChange?.(mode);
      };
      engineRef.current.onHeadpatXp = onHeadpatXp;
    }, [onPetReaction, onSitStateChange, onBoundsUpdate, onHeadpatCursorChange, onHeadpatXp]);

    useEffect(() => {
      if (!engineRef.current || !vrmUrl) return;
      onLoadStateChange?.(true);
      let cancelled = false;
      void engineRef.current.loadVrm(vrmUrl, vrmaUrls).finally(() => {
        if (!cancelled) onLoadStateChange?.(false);
      });
      return () => {
        cancelled = true;
      };
    }, [vrmUrl, vrmaUrls, onLoadStateChange]);

    useEffect(() => {
      if (!engineRef.current || Object.keys(overlayImageUrls).length === 0) return;
      engineRef.current.setOverlayImageUrls(overlayImageUrls);
    }, [overlayImageUrls]);

    useEffect(() => {
      if (!engineRef.current) return;
      engineRef.current.setOverlayMode(overlayMode);
    }, [overlayMode]);

    useEffect(() => {
      if (!engineRef.current) return;
      engineRef.current.interactiveEnabled = interactiveEnabled;
      engineRef.current.fpsCap = fpsCap;
      engineRef.current.setQualityTier(qualityTier);
      engineRef.current.cursorLookAt = cursorLookAt;
      engineRef.current.autoBlink = autoBlink;
      engineRef.current.petWanderEnabled = petWanderEnabled;
      engineRef.current.bondLevel = bondLevel;
    }, [interactiveEnabled, fpsCap, qualityTier, cursorLookAt, autoBlink, petWanderEnabled, bondLevel]);

    useEffect(() => {
      if (!engineRef.current || !emotion) return;
      engineRef.current.setEmotionAndAction(emotion.expression, emotion.action);
    }, [emotion]);

    return (
      <div
        ref={wrapRef}
        className={`vrm-canvas-wrap ${ghostFade ? 'ghost-fade' : ''}`}
      />
    );
  }
);

export const VrmStage = React.memo(VrmStageInner);
