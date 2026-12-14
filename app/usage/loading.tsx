export default function Loading() {
  return (
    <div className="animate-pulse space-y-6">
      {/* Usage meter skeletons: Active Alerts and Monthly LLM Token Quota */}
      <div className="space-y-4">
        {[1, 2].map((i) => (
          <div
            key={i}
            className="h-28 rounded-lg border border-gray-700 bg-gray-800"
          />
        ))}
      </div>
    </div>
  );
}
