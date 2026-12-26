"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { fieldDefaults, mountHexField, type EvaHexFieldCurve, type EvaHexFieldMode } from "./field-canvas";
import { FIELD_SKIN, useEvaTheme } from "./theme";
import "./styles/evangelion-hex-field.css";

export type { EvaHexFieldCurve, EvaHexFieldMode } from "./field-canvas";

/**
 * EvaHexField: a live hexagonal lattice on a canvas, with an optional label
 * plate over it and optional caution bands above and below. A generic status
 * surface: a shield or quota that is holding, a zone that is breached, an
 * incident that spreads across a fleet.
 *
 * Every mode takes the same labels: a plate (`eyebrow`, `title`, `subtitle`),
 * callout `tags` at the top left and an `alarm` at the top right. Leave any of
 * them out to drop it, or pass `label={false}` to remove them all.
 * `bands={false}` removes both caution bands, `nameplate` (omitted) leaves the
 * top band plain.
 *
 * In "spread" mode a front grows from a seed until it covers the field. It only
 * ever advances: `spreadDuration` sets how long that takes, `spreadCurve` how
 * it accelerates, and `spreadProgress` drives it yourself (0 to 1).
 */

/** a callout tag drawn at the top left of the field */
export interface EvaHexFieldTag {
  code: string;
  label: string;
}

export interface EvaHexFieldProps {
  /**
   * operation: a calm ember cluster. breach: a fixed crimson body.
   * spread: a dense mesh where a front grows from a seed until it covers the
   * whole field.
   */
  mode?: EvaHexFieldMode;
  /** 0 to 100: how strong the field reads */
  intensity?: number;
  /** show the labels (plate, tags, alarm); false removes all of them */
  label?: boolean;
  /** small line above the title (a unit or source name) */
  eyebrow?: ReactNode;
  /** the plate's main line */
  title?: ReactNode;
  /** the line under the rule */
  subtitle?: ReactNode;
  /** text in the plate at the centre of the top band; omit for a plain band */
  nameplate?: ReactNode;
  /** caution bands: both (true), none (false), or just one */
  bands?: boolean | "top" | "bottom";
  /** the outer frame line */
  frame?: boolean;
  /** pointer glow, click ripples and drag trails */
  interactive?: boolean;
  /** Track movement over foreground content while keeping clicks on the field local. */
  pointerTarget?: HTMLElement;
  /** callout tags at the top left */
  tags?: EvaHexFieldTag[];
  /** an alarm plate at the top right */
  alarm?: { line?: ReactNode; word: ReactNode } | null;
  /** spread mode: seconds for the front to cover the whole field */
  spreadDuration?: number;
  /** spread mode: how the front advances over that time */
  spreadCurve?: EvaHexFieldCurve;
  /** spread mode: start again from the seed once the field is covered */
  spreadLoop?: boolean;
  /** spread mode: drive the front yourself, 0 (seed) to 1 (covered); overrides the clock */
  spreadProgress?: number;
  /** accessible name of the canvas */
  ariaLabel?: string;
  className?: string;
}

export function EvaHexField({
  mode = fieldDefaults.mode,
  intensity = fieldDefaults.intensity,
  label,
  eyebrow,
  title = "FIELD ACTIVE",
  subtitle,
  nameplate,
  bands = true,
  frame = true,
  interactive = fieldDefaults.interactive,
  pointerTarget,
  tags = [],
  alarm = null,
  spreadDuration = fieldDefaults.spreadDuration,
  spreadCurve = fieldDefaults.spreadCurve,
  spreadLoop = fieldDefaults.spreadLoop,
  spreadProgress,
  ariaLabel,
  className,
}: EvaHexFieldProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const skin = FIELD_SKIN[useEvaTheme()];
  const options = useRef({ mode, intensity, interactive, skin, spreadDuration, spreadCurve, spreadLoop, spreadProgress });

  useEffect(() => {
    options.current = { mode, intensity, interactive, skin, spreadDuration, spreadCurve, spreadLoop, spreadProgress };
  }, [mode, intensity, interactive, skin, spreadDuration, spreadCurve, spreadLoop, spreadProgress]);

  useEffect(() => {
    if (wrapRef.current) return mountHexField(wrapRef.current, pointerTarget, () => options.current);
  }, [pointerTarget]);

  const overlayVisible = label ?? true;
  const hasLine = (v: ReactNode) => v !== undefined && v !== null && v !== false && v !== "";
  const showTop = bands === true || bands === "top";
  const showBot = bands === true || bands === "bottom";

  return (
    <div
      ref={wrapRef}
      className={className ? `eu-atf ${className}` : "eu-atf"}
      data-mode={mode}
      data-frame={frame ? undefined : "none"}
      data-bands={showTop && showBot ? undefined : showTop ? "top" : showBot ? "bottom" : "none"}
    >
      {showTop && (
        <div className="eu-atf-band eu-atf-band-top" aria-hidden={hasLine(nameplate) ? undefined : true}>
          {hasLine(nameplate) && (
            <div className="eu-atf-nameplate">
              <span>{nameplate}</span>
            </div>
          )}
        </div>
      )}

      <div className="eu-atf-stage">
        <canvas
          className="eu-atf-canvas"
          data-bloom
          role="img"
          aria-label={ariaLabel ?? `Hex field, ${mode}, ${Math.round(intensity)}%`}
        />

        {overlayVisible && (tags.length > 0 || alarm) && (
          <div className="eu-atf-spread" aria-hidden>
            {tags.length > 0 && (
              <div className="eu-atf-tags">
                {tags.map((t) => (
                  <div key={t.code} className="eu-atf-tag">
                    <span className="eu-atf-tag-code">{t.code}</span>
                    <span className="eu-atf-tag-label">{t.label}</span>
                  </div>
                ))}
              </div>
            )}
            {alarm && (
              <div className="eu-atf-alarm">
                {hasLine(alarm.line) && <span className="eu-atf-alarm-line">{alarm.line}</span>}
                <span className="eu-atf-alarm-word">{alarm.word}</span>
              </div>
            )}
          </div>
        )}

        {overlayVisible && (hasLine(eyebrow) || hasLine(title) || hasLine(subtitle)) && (
          <div className="eu-atf-plate-outer" aria-live="polite">
            <div className="eu-atf-plate-inner">
              {hasLine(eyebrow) && <div className="eu-atf-unit">{eyebrow}</div>}
              {hasLine(title) && <div className="eu-atf-headline">{title}</div>}
              {hasLine(title) && hasLine(subtitle) && <div className="eu-atf-rule" aria-hidden />}
              {hasLine(subtitle) && <div className="eu-atf-subline">{subtitle}</div>}
            </div>
          </div>
        )}
      </div>

      {showBot && <div className="eu-atf-band eu-atf-band-bot" aria-hidden />}
    </div>
  );
}

/** @deprecated use EvaHexField (props: eyebrow, title, subtitle, nameplate, label) */
export type EvaAtFieldMode = EvaHexFieldMode;
/** @deprecated use EvaHexFieldTag */
export type EvaAtFieldTag = EvaHexFieldTag;
/** @deprecated use EvaHexFieldProps */
export interface EvaAtFieldMonitorProps extends Omit<EvaHexFieldProps, "label"> {
  unitLabel?: ReactNode;
  headline?: ReactNode;
  subline?: ReactNode;
  headerJp?: ReactNode;
  showOverlay?: boolean;
}
/** @deprecated use EvaHexField */
export function EvaAtFieldMonitor({ unitLabel, headline, subline, headerJp, showOverlay, ...rest }: EvaAtFieldMonitorProps) {
  return (
    <EvaHexField
      eyebrow={unitLabel}
      title={headline}
      subtitle={subline}
      nameplate={headerJp}
      label={showOverlay}
      {...rest}
    />
  );
}
