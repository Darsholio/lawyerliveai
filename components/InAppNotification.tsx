import React, { useEffect, useState } from 'react';

export default function InAppNotification({ notification }) {
  if (!notification) return null;

  return (
    <div style={{
      position: 'fixed',
      top: '20px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 99999,
      background: '#1e293b',
      color: '#fff',
      padding: '12px 20px',
      borderRadius: '12px',
      boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
      display: 'flex',
      alignItems: 'center',
      gap: '15px',
      direction: 'rtl',
      animation: 'slideDown 0.3s ease'
    }}>
      <div>
        <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 'bold' }}>{notification.title}</h4>
        <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#cbd5e1' }}>{notification.message}</p>
      </div>
    </div>
  );
}