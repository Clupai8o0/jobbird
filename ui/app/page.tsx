import { redirect } from 'next/navigation';

// The dashboard is hidden for now — jobs is the home surface.
export default function HomePage() {
  redirect('/jobs');
}
