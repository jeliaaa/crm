import { BarChart3 } from 'lucide-react';
import StatisticsView from '@/components/stats/StatisticsView';
import { parseRange } from '@/lib/callStats';

export const dynamic = 'force-dynamic';

export default function StatisticsPage({ searchParams }: { searchParams: { range?: string } }) {
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="flex items-center gap-2 mb-1">
        <BarChart3 className="text-indigo-600" size={22} />
        <h1 className="text-2xl font-bold text-slate-900">Statistics</h1>
      </div>
      <p className="text-sm text-slate-500 mb-6">
        Talk time, interest and conversion across every call and client category.
      </p>
      <StatisticsView range={parseRange(searchParams.range)} basePath="/statistics" />
    </div>
  );
}
