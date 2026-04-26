import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

const LOGO_FILE_PATH =
  "C:\\Users\\neoky\\OneDrive\\바탕 화면\\Cursor\\QR Code\\JGC.jpg";

export async function GET() {
  try {
    const logoBuffer = await readFile(LOGO_FILE_PATH);

    return new NextResponse(logoBuffer, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return NextResponse.json(
      { message: "Logo file not found." },
      { status: 404 },
    );
  }
}
