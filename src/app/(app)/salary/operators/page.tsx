import { SalarySheet } from '../sheet';

/** Salary → Operators: the AJAX machine operators, staff on a fixed salary paid by the firm that runs the machines. */
export default function OperatorSalaryPage({ searchParams }: { searchParams: Promise<{ month?: string; from?: string; to?: string; error?: string }> }) {
  return <SalarySheet tab="operator" searchParams={searchParams} />;
}
