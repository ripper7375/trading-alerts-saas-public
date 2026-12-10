import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { getServerTranslator } from '@/lib/i18n/server-translator';

/**
 * Public blog. There is no article yet, so the page says that instead of
 * listing posts that cannot be opened.
 */
export default async function BlogPage() {
  const t = await getServerTranslator();

  return (
    <div className="bg-slate-50 text-slate-900 dark:bg-[#050609] dark:text-slate-100">
      <div className="container mx-auto max-w-6xl px-4 py-16 md:px-6">
        <div className="space-y-10">
          <div className="mx-auto max-w-2xl space-y-4 text-center">
            <Badge className="border-amber-500/40 bg-amber-500/15 px-3 py-1 font-mono text-xs text-amber-700 dark:text-amber-400">
              {t('DavinTrade Research & Insights')}
            </Badge>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 md:text-5xl">
              {t('Trading Intelligence Blog')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {t('Notes on quantitative trading and gold market structure.')}
            </p>
          </div>

          <Card className="mx-auto max-w-2xl border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#090b14]/90">
            <CardContent className="py-16 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {t('No articles yet.')}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
