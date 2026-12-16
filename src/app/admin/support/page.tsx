import type { Metadata } from "next";
import { AdminSupportDashboard } from "./AdminSupportDashboard";

export const metadata: Metadata = {
  title: "問い合わせ管理 | tanuki",
  description: "ユーザーから届いた問い合わせ、添付スクリーンショット、対応ステータスを管理します。",
};

export default function AdminSupportPage() {
  return <AdminSupportDashboard />;
}
