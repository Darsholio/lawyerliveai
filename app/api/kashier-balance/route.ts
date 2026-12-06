import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const merchantId = process.env.KASHIER_MERCHANT_ID;
    const apiKey =  process.env.KASHIER_SECRET_KEY;

    if (!merchantId || !apiKey) {
      return NextResponse.json({ success: false, error: 'Missing credentials' }, { status: 400 });
    }

    // إضافة Bearer لضمان قبول المفتاح من كاشير v3 وتجنب الـ 401
    const authHeader = apiKey.startsWith('Bearer ') ? apiKey : `Bearer ${apiKey}`;

    const response = await fetch(`https://api.kashier.io/v3/payment/settlement/windows?limit=1&page=1`, {
      method: 'GET',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    });

    const data = await response.json();
    console.log("Kashier API Response Data:", data);

    if (!response.ok || data.message !== 'success') {
      return NextResponse.json({ 
        success: false, 
        error: data?.error?.message || data?.message || 'Failed to fetch from Kashier',
        details: data 
      }, { status: response.status });
    }

    // التفنيطة اللي سألت عليها: بنجاح بنجيب أول عنصر من الـ data array
    const windows = data?.data || [];
    const latestWindow = windows.length > 0 ? windows[0] : {};

    return NextResponse.json({
      success: true,
      availableBalance: Number(latestWindow.totalSettlementAmount ?? 0), // هتاخد 9450
      totalBalance: Number(latestWindow.totalOriginalAmount ?? 0),         // هتاخد 10000
      ongoingTransfers: Number(latestWindow.transactionsCount ?? 0),       // هتاخد 12
      holdBalance: 0,
      currency: 'EGP',
    });
  } catch (error: any) {
    console.error("API Balance Exception:", error);
    return NextResponse.json({ success: false, error: error?.message }, { status: 500 });
  }
}