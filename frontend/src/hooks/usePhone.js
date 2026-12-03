// hooks/usePhone.js — true on a phone-width screen (the Android app, or the
// site on a phone held upright).
//
// The same width as the phone rules in index.css, so the two always agree.
// Pages use it for layouts that need different pieces rather than just
// different sizes: the side menu instead of the top bar, the Filters menu and
// the shorter card table on a set page.

import { useEffect, useState } from 'react';

export const PHONE_QUERY = '(max-width: 640px)';

export function usePhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const changed = () => setPhone(mq.matches);
    mq.addEventListener('change', changed);
    changed();
    return () => mq.removeEventListener('change', changed);
  }, []);
  return phone;
}
