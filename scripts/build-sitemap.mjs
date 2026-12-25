#!/usr/bin/env node
// Tự sinh lại sitemap.xml, có kèm từng trang chi tiết sản phẩm.
//
// VÌ SAO CẦN: sitemap viết tay chỉ liệt kê 4 trang tĩnh. Trong khi trang chi tiết sản
// phẩm mới là nơi khách gõ "nồi cơm điện kim long giá bao nhiêu" đáp xuống. Google
// không có danh sách những trang đó nên rất chậm tìm ra, nhất là khi nội dung sản phẩm
// do JavaScript dựng lên chứ không nằm sẵn trong HTML.
//
// CÁCH DÙNG:
//   node scripts/build-sitemap.mjs                     -> lấy danh sách sản phẩm từ Supabase
//   node scripts/build-sitemap.mjs --from-file x.json  -> lấy từ file (dùng để chạy thử)
//   node scripts/build-sitemap.mjs --dry-run           -> chỉ in ra, không ghi đè file
//
// Địa chỉ và khoá Supabase đọc thẳng từ js/shared.js để chỉ có một nơi khai báo.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const GOC_REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_URL = 'https://huynhphucap.github.io/kimlongtn';
const DUONG_DAN_SITEMAP = join(GOC_REPO, 'sitemap.xml');

// Các trang cố định. priority là gợi ý mức quan trọng tương đối trong website.
const TRANG_TINH = [
  { file: 'index.html',     changefreq: 'weekly',  priority: '1.0' },
  { file: 'san-pham.html',  changefreq: 'daily',   priority: '0.9' },
  { file: 'khuyen-mai.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'lien-he.html',   changefreq: 'monthly', priority: '0.6' }
];

function docCauHinhSupabase() {
  const js = readFileSync(join(GOC_REPO, 'js', 'shared.js'), 'utf8');
  const url = js.match(/const SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
  const key = js.match(/const SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
  if (!url || !key) {
    throw new Error('Không đọc được SUPABASE_URL / SUPABASE_ANON_KEY trong js/shared.js');
  }
  return { url, key };
}

async function layDanhSachSanPham() {
  const { url, key } = docCauHinhSupabase();
  const dich = `${url}/rest/v1/products?select=id&order=id.asc&limit=5000`;

  const ngat = AbortSignal.timeout(30000);
  const res = await fetch(dich, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: ngat });

  if (!res.ok) {
    throw new Error(`Supabase trả về HTTP ${res.status}. Project có thể đang bị tạm dừng.`);
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('Supabase trả về dữ liệu không đúng dạng danh sách.');
  return rows.map(r => r.id).filter(id => id !== null && id !== undefined);
}

function dungSitemap(idSanPham, ngay) {
  const muc = [];

  for (const t of TRANG_TINH) {
    muc.push(
      `  <url>\n` +
      `    <loc>${SITE_URL}/${t.file}</loc>\n` +
      `    <lastmod>${ngay}</lastmod>\n` +
      `    <changefreq>${t.changefreq}</changefreq>\n` +
      `    <priority>${t.priority}</priority>\n` +
      `  </url>`
    );
  }

  for (const id of idSanPham) {
    // &amp; không cần ở đây vì chỉ có một tham số, nhưng vẫn mã hoá id cho an toàn
    muc.push(
      `  <url>\n` +
      `    <loc>${SITE_URL}/chi-tiet-san-pham.html?id=${encodeURIComponent(id)}</loc>\n` +
      `    <lastmod>${ngay}</lastmod>\n` +
      `    <changefreq>weekly</changefreq>\n` +
      `    <priority>0.7</priority>\n` +
      `  </url>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
         `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
         muc.join('\n') + `\n</urlset>\n`;
}

// Lấy danh sách địa chỉ trong sitemap hiện có, để biết nội dung có thật sự đổi không
function docDiaChiHienCo() {
  try {
    const cu = readFileSync(DUONG_DAN_SITEMAP, 'utf8');
    return [...cu.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  } catch {
    return [];
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const iFile = args.indexOf('--from-file');

  let idSanPham;
  if (iFile !== -1) {
    const duLieu = JSON.parse(readFileSync(args[iFile + 1], 'utf8'));
    idSanPham = duLieu.map(r => (typeof r === 'object' ? r.id : r));
  } else {
    idSanPham = await layDanhSachSanPham();
  }

  const ngay = new Date().toISOString().slice(0, 10);
  const moi = dungSitemap(idSanPham, ngay);

  // CHỈ ghi lại khi danh sách địa chỉ thật sự khác. Nếu tuần nào cũng ghi đè thì lastmod
  // tuần nào cũng mới trong khi nội dung không đổi — Google thấy sai sự thật sẽ bỏ qua
  // luôn trường này.
  const diaChiCu = docDiaChiHienCo();
  const diaChiMoi = [...moi.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const giongNhau = diaChiCu.length === diaChiMoi.length && diaChiCu.every((v, i) => v === diaChiMoi[i]);

  console.log(`Trang tĩnh      : ${TRANG_TINH.length}`);
  console.log(`Trang sản phẩm  : ${idSanPham.length}`);
  console.log(`Tổng địa chỉ    : ${diaChiMoi.length} (trước đây ${diaChiCu.length})`);

  if (giongNhau) {
    console.log('Danh sách không đổi — giữ nguyên sitemap.xml để lastmod không bị làm mới oan.');
    return;
  }
  if (dryRun) {
    console.log('--dry-run: không ghi file. Nội dung sẽ là:\n');
    console.log(moi.split('\n').slice(0, 20).join('\n') + '\n  ...');
    return;
  }

  writeFileSync(DUONG_DAN_SITEMAP, moi, 'utf8');
  console.log('Đã ghi lại sitemap.xml');
}

main().catch(err => {
  console.error('LỖI:', err.message);
  // Thoát khác 0 để workflow dừng lại và KHÔNG commit sitemap thiếu sản phẩm. Thà giữ
  // sitemap cũ còn hơn ghi đè bằng bản rỗng khi cơ sở dữ liệu đang hỏng.
  process.exit(1);
});
