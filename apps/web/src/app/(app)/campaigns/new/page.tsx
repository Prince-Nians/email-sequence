import type { Metadata } from 'next';
import { CampaignEditor } from './campaign-editor';

export const metadata: Metadata = { title: 'New campaign' };

export default function NewCampaignPage() {
  return <CampaignEditor />;
}
