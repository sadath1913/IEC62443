/**
 * useSessionTimeout.js
 *
 * Monitors user activity. After the configured idle timeout (default 30 min, set by an Admin):
 *   1. Shows a warning modal (WARN_MS before logout)
 *   2. "Stay logged in" → resets the timer
 *   3. No action → calls onLogout() and redirects to /login
 *
 * Activity events: mousemove, keydown, mousedown, touchstart, scroll, click
 */
import { useState, useEffect, useRef, useCallback } from 'react';

const DEFAULT_IDLE_MIN = 30;        // matches the server default (Admin-configurable)
const CHECK_MS  =       15 * 1000;  // poll every 15 s
const PING_MS   =       60 * 1000;  // keep the server session in step with activity

const ACTIVITY_EVENTS = ['mousemove','keydown','mousedown','touchstart','scroll','click'];

export default function useSessionTimeout({ onLogout, enabled, idleMinutes, onKeepAlive }) {
  // Idle limit comes from the Admin-configured server setting (default 30 min).
  const IDLE_MS = Math.max(1, Number(idleMinutes) || DEFAULT_IDLE_MIN) * 60 * 1000;
  const WARN_MS = Math.min(2 * 60 * 1000, Math.floor(IDLE_MS / 3));
  const idleRef = useRef(IDLE_MS);
  const warnRef = useRef(WARN_MS);
  idleRef.current = IDLE_MS; warnRef.current = WARN_MS;
  const keepAliveRef = useRef(onKeepAlive);
  const lastPingRef  = useRef(Date.now());
  useEffect(() => { keepAliveRef.current = onKeepAlive; }, [onKeepAlive]);
  const [showWarning, setShowWarning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const lastActivityRef = useRef(Date.now());
  const warningShownRef = useRef(false);
  const countdownRef    = useRef(null);
  const checkRef        = useRef(null);
  const onLogoutRef     = useRef(onLogout);
  useEffect(() => { onLogoutRef.current = onLogout; }, [onLogout]);

  const resetActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    // Active use must also reset the SERVER-side idle timer, which only moves
    // on API requests — ping at most once a minute while the user is active.
    if (Date.now() - lastPingRef.current > PING_MS && keepAliveRef.current) {
      lastPingRef.current = Date.now();
      Promise.resolve(keepAliveRef.current()).catch(() => {});
    }
    if (warningShownRef.current) {
      warningShownRef.current = false;
      setShowWarning(false);
      clearInterval(countdownRef.current);
    }
  }, []);

  const stayLoggedIn = useCallback(() => {
    resetActivity();
    // Explicit "Stay logged in" always refreshes the server session.
    lastPingRef.current = Date.now();
    if (keepAliveRef.current) Promise.resolve(keepAliveRef.current()).catch(() => {});
  }, [resetActivity]);

  useEffect(() => {
    if (!enabled) return;

    ACTIVITY_EVENTS.forEach(ev =>
      window.addEventListener(ev, resetActivity, { passive: true })
    );

    checkRef.current = setInterval(() => {
      const idle          = Date.now() - lastActivityRef.current;
      const timeUntilOut  = idleRef.current - idle;

      if (timeUntilOut <= 0) {
        clearInterval(checkRef.current);
        clearInterval(countdownRef.current);
        setShowWarning(false);
        warningShownRef.current = false;
        onLogoutRef.current();
        return;
      }

      if (timeUntilOut <= warnRef.current && !warningShownRef.current) {
        warningShownRef.current = true;
        setShowWarning(true);
        setSecondsLeft(Math.ceil(timeUntilOut / 1000));

        countdownRef.current = setInterval(() => {
          const rem = Math.ceil(
            (idleRef.current - (Date.now() - lastActivityRef.current)) / 1000
          );
          setSecondsLeft(Math.max(0, rem));
        }, 1000);
      }
    }, CHECK_MS);

    return () => {
      ACTIVITY_EVENTS.forEach(ev => window.removeEventListener(ev, resetActivity));
      clearInterval(checkRef.current);
      clearInterval(countdownRef.current);
    };
  }, [enabled, resetActivity]);

  return { showWarning, secondsLeft, stayLoggedIn };
}
