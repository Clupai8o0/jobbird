interface RateLimitIndicatorProps {
  remaining: number;
}

export default function RateLimitIndicator({
  remaining,
}: RateLimitIndicatorProps) {
  return (
    <div className="text-sm text-gray-600 mb-2">
      Tool calls remaining: <span className="font-semibold">{remaining}/30</span>
    </div>
  );
}
