import SemanticIcon from '@/components/ui/SemanticIcon';
import type { Achievement } from '@/services/social/achievements';
import { forwardRef } from 'react';

export type ShareFormat = 'story' | 'square';

export interface ShareCardData {
  achievement: Achievement;
  name: string;
  initials: string;
  date: string;
}

interface ShareCardProps {
  data: ShareCardData;
  format: ShareFormat;
}

const INK = '#171512';
const MUTED = '#6B6558';
const GOLD = '#B08D57';
const MARBLE = '#F3F0E5';
const OUTLINE = '#C9C2AE';

/**
 * Plantilla dedicada y controlada para html2canvas: tamaños fijos 360×640
 * (historia) y 360×360 (cuadrado), fuentes del sistema y sin CSS externo
 * dependiente del tema. La exportación escala ×3 a 1080×1920 / 1080×1080.
 */
export const ShareCard = forwardRef<HTMLDivElement, ShareCardProps>(function ShareCard(
  { data, format },
  ref
) {
  const story = format === 'story';
  return (
    <div
      ref={ref}
      data-share-card={format}
      style={{
        width: 360,
        height: story ? 640 : 360,
        boxSizing: 'border-box',
        background: MARBLE,
        color: INK,
        border: `1px solid ${OUTLINE}`,
        padding: story ? 30 : 22,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        overflow: 'hidden',
      }}
    >
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            letterSpacing: '0.28em',
            fontSize: 9,
            textTransform: 'uppercase',
            color: MUTED,
          }}
        >
          <span>Althea</span>
          <span style={{ color: GOLD }}>Logros</span>
        </div>
        <div style={{ height: 1, background: OUTLINE, marginTop: 14 }} />
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        {/* Contenedor listo para una animación Lottie futura; hoy ilustra el SVG. */}
        <div
          data-lottie-slot="achievement"
          style={{
            width: story ? 92 : 64,
            height: story ? 92 : 64,
            borderRadius: '50%',
            border: `1.5px solid ${GOLD}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: GOLD,
            marginBottom: story ? 22 : 12,
            background: 'rgba(176,141,87,0.08)',
          }}
        >
          <SemanticIcon name={data.achievement.icon} size={story ? 40 : 28} ariaHidden />
        </div>
        <p
          style={{
            margin: 0,
            fontSize: 9,
            letterSpacing: '0.3em',
            textTransform: 'uppercase',
            color: GOLD,
          }}
        >
          {data.achievement.unlocked ? 'Logro desbloqueado' : 'En camino'}
        </p>
        <h2
          style={{
            margin: story ? '10px 0 0' : '6px 0 0',
            fontFamily: 'Georgia, "Times New Roman", serif',
            fontWeight: 400,
            fontSize: story ? 34 : 24,
            lineHeight: 1.15,
            color: INK,
          }}
        >
          {data.achievement.title}
        </h2>
        {story && (
          <p
            style={{
              margin: '14px 0 0',
              fontSize: 13,
              lineHeight: 1.6,
              color: MUTED,
              maxWidth: 260,
            }}
          >
            {data.achievement.description}
          </p>
        )}
        <p
          style={{
            margin: story ? '18px 0 0' : '8px 0 0',
            fontSize: 12,
            lineHeight: 1.5,
            color: INK,
            fontStyle: 'italic',
            maxWidth: 250,
          }}
        >
          “{data.achievement.shareLine}”
        </p>
      </div>

      <div>
        <div style={{ height: 1, background: OUTLINE, marginBottom: 12 }} />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: INK,
                color: MARBLE,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 12,
                letterSpacing: '0.08em',
                flexShrink: 0,
              }}
            >
              {data.initials}
            </div>
            <div style={{ minWidth: 0 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: 12,
                  fontWeight: 600,
                  color: INK,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: 180,
                }}
              >
                {data.name}
              </p>
              <p style={{ margin: '2px 0 0', fontSize: 10, color: MUTED }}>{data.date}</p>
            </div>
          </div>
          <span
            style={{
              fontSize: 9,
              letterSpacing: '0.18em',
              color: MUTED,
              textTransform: 'uppercase',
            }}
          >
            Un paso a la vez
          </span>
        </div>
      </div>
    </div>
  );
});
