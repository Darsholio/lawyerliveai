'use client';

export default function OfflinePage() {
  return (
    <div style={{
      margin: 0,
      padding: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      height: '100vh',
      backgroundColor: '#f8f9fa',
      color: '#333',
      fontFamily: 'system-ui, -apple-system, sans-serif'
    }}>
      <div style={{
        background: '#ffffff',
        padding: '40px',
        borderRadius: '12px',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.08)',
        textAlign: 'center',
        maxWidth: '400px',
        width: '90%'
      }}>
        <div style={{ fontSize: '50px', marginBottom: '20px' }}>⚠️</div>
        <h1 style={{ fontSize: '22px', marginBottom: '10px', color: '#d9534f' }}>
          لا يوجد اتصال بالإنترنت
        </h1>
        <p style={{ color: '#666', fontSize: '15px', marginBottom: '25px', lineHeight: '1.6' }}>
          يبدو أنك فقدت الاتصال بالشبكة حالياً. يرجى التحقق من الإنترنت والمحاولة مرة أخرى.
        </p>
        <button
          onClick={() => window.location.reload()}
          style={{
            backgroundColor: '#0070f3',
            color: '#fff',
            border: 'none',
            padding: '12px 24px',
            fontSize: '16px',
            borderRadius: '8px',
            cursor: 'pointer',
            width: '100%'
          }}
        >
          إعادة المحاولة
        </button>
      </div>
    </div>
  );
}