import { NextRequest, NextResponse } from 'next/server';
import { getUserById, deleteUser } from '@/lib/db';

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  const user = await getUserById(params.id);
  if (!user) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json(user);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  await deleteUser(params.id);
  return new NextResponse(null, { status: 204 });
}
