'use client';

import React, { useEffect } from 'react';

interface SplashScreenProps {
  onComplete: () => void;
  duration?: number;
}

export default function SplashScreen({ onComplete, duration = 0 }: SplashScreenProps) {
  useEffect(() => {
    onComplete();
  }, [onComplete]);

  return null;
}