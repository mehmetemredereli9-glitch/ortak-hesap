// Rapor gizli bir çerçevede açılıp yazdırılır; tarayıcı "PDF olarak kaydet" sunar. Yeni sekme açılmaz (açılır pencere engeli).
export function printHtml(html: string): Promise<void> {
  document.getElementById('rapor')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'rapor';
  frame.title = 'Rapor';
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.srcdoc = html;
  return new Promise((ok) => {
    frame.onload = () => { frame.contentWindow!.focus(); frame.contentWindow!.print(); ok(); };
    document.body.append(frame);
  });
}
