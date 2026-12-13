'use client';

// A form that sends itself as soon as one of its fields changes, so a filter applies without a button.
export function FilterForm(props: React.ComponentProps<'form'>) {
  return <form {...props} onChange={(e) => e.currentTarget.requestSubmit()} />;
}
