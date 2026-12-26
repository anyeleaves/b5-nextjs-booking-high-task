import './globals.css';

export const metadata = {
  title: '在线预约',
  description: '页面 + Next.js 路由接口的预约示例',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
