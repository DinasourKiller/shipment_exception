import React from 'react';
import { CheckCircle2, Clock, Cpu, Sparkles } from 'lucide-react';

export default function ProgressiveLoader({
  progress = 0,
  currentStep,
  step,
  elapsedSeconds = 0,
  steps = [],
  modelName = 'Gemma-2:2b (Local Ollama)',
}) {
  const defaultSteps = [
    {
      title: 'Neural Runtime Handshake',
      description: 'Connecting to local Gemma-2 (2B) Ollama daemon & loading weights',
    },
    {
      title: 'IoT Telematics Ingestion',
      description: 'Correlating temperature sensor time-series, GPS coordinates & threshold curves',
    },
    {
      title: 'Forensic Diagnostic Synthesis',
      description: 'Isolating mechanical anomaly signatures, compressor duty cycles & root cause',
    },
    {
      title: 'SLA Contract & Playbook Alignment',
      description: 'Cross-referencing Carrier Master Service Agreement & tactical recovery playbooks',
    },
  ];

  const activeSteps = steps.length > 0 ? steps : defaultSteps;
  const clampedProgress = Math.min(Math.max(Math.round(progress), 0), 100);
  const resolvedStep =
    typeof currentStep === 'number'
      ? currentStep
      : typeof step === 'number'
      ? step
      : Math.min(activeSteps.length - 1, Math.floor((clampedProgress / 100) * activeSteps.length));

  return (
    <div
      style={{
        padding: '24px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        background: '#FFFFFF',
      }}
    >
      {/* Top Banner: AI Model & Elapsed Time */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          borderRadius: '8px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              background: '#EEF2FF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#4338CA',
            }}
          >
            <Cpu size={16} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase' }}>
              Active Inference Engine
            </div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>
              {modelName}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#64748B', fontSize: '12px', fontWeight: 600 }}>
          <Clock size={14} />
          <span>Elapsed: <strong style={{ color: '#0F172A', fontFamily: 'monospace' }}>{elapsedSeconds.toFixed(1)}s</strong></span>
        </div>
      </div>

      {/* Progress Bar & Percentage */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sparkles size={14} color="#4F46E5" />
            <span>Diagnostic Synthesis Progress</span>
          </span>
          <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', fontFamily: 'monospace' }}>
            {clampedProgress}%
          </span>
        </div>

        <div
          style={{
            height: '8px',
            width: '100%',
            background: '#E2E8F0',
            borderRadius: '9999px',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${clampedProgress}%`,
              background: 'linear-gradient(90deg, #0F172A 0%, #4338CA 50%, #6366F1 100%)',
              borderRadius: '9999px',
              transition: 'width 0.25s ease-out',
            }}
          />
        </div>
      </div>

      {/* Progressive Stage Steps Checklist */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {activeSteps.map((stepItem, idx) => {
          const isDone = idx < resolvedStep || clampedProgress >= 100;
          const isCurrent = idx === resolvedStep && clampedProgress < 100;
          const isPending = idx > resolvedStep && clampedProgress < 100;

          return (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '12px',
                padding: '10px 12px',
                borderRadius: '8px',
                background: isCurrent ? '#F0F4FF' : isDone ? '#F8FAFC' : '#FFFFFF',
                border: isCurrent
                  ? '1px solid #C7D2FE'
                  : isDone
                  ? '1px solid #E2E8F0'
                  : '1px dashed #E2E8F0',
                transition: 'all 0.2s ease',
              }}
            >
              {/* Step Status Icon / Indicator */}
              <div style={{ marginTop: '1px', flexShrink: 0 }}>
                {isDone ? (
                  <CheckCircle2 size={18} color="#16A34A" />
                ) : isCurrent ? (
                  <div
                    style={{
                      width: '18px',
                      height: '18px',
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      style={{
                        animation: 'spin 1s linear infinite',
                      }}
                    >
                      <circle
                        cx="12"
                        cy="12"
                        r="9"
                        stroke="#C7D2FE"
                        strokeWidth="3"
                        fill="none"
                      />
                      <path
                        d="M12 3a9 9 0 0 1 9 9"
                        stroke="#4338CA"
                        strokeWidth="3"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </svg>
                  </div>
                ) : (
                  <div
                    style={{
                      width: '18px',
                      height: '18px',
                      borderRadius: '50%',
                      border: '2px solid #CBD5E1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#94A3B8',
                    }}
                  >
                    {idx + 1}
                  </div>
                )}
              </div>

              {/* Step Content */}
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    fontSize: '12.5px',
                    fontWeight: isCurrent || isDone ? 700 : 500,
                    color: isCurrent ? '#1E1B4B' : isDone ? '#0F172A' : '#94A3B8',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span>{stepItem.title}</span>
                  {isCurrent && (
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 800,
                        color: '#4338CA',
                        background: '#E0E7FF',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        textTransform: 'uppercase',
                        letterSpacing: '0.3px',
                      }}
                    >
                      Analyzing...
                    </span>
                  )}
                  {isDone && (
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        color: '#15803D',
                        background: '#DCFCE7',
                        padding: '1px 6px',
                        borderRadius: '4px',
                      }}
                    >
                      Verified
                    </span>
                  )}
                </div>
                <div
                  style={{
                    fontSize: '11.5px',
                    color: isCurrent ? '#475569' : isDone ? '#64748B' : '#94A3B8',
                    marginTop: '2px',
                    lineHeight: 1.4,
                  }}
                >
                  {stepItem.description}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer reassurance */}
      <div
        style={{
          textAlign: 'center',
          fontSize: '11px',
          color: '#64748B',
          fontStyle: 'italic',
        }}
      >
        Running offline neural inference locally. No proprietary shipment telematics leave your network boundary.
      </div>
    </div>
  );
}
