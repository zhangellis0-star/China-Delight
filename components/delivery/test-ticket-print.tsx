"use client";
export function TestTicketPrint() {
  return <button type="button" onClick={() => window.print()} className="focus-ring mb-5 rounded-md bg-china-red px-4 py-3 font-black text-white print:hidden">Print test ticket</button>;
}
