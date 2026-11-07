"""Generate the same dated sample archive served by the application.

Run from the repository root using the backend environment.
"""
import argparse
from datetime import date
from pathlib import Path
from po_automation.features.demo.sample_pdfs import business_today, generate_archive

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference-date", type=date.fromisoformat)
    parser.add_argument("--output", type=Path, default=Path("output/pdf/purchase-orders.zip"))
    args = parser.parse_args()
    reference = args.reference_date or business_today()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(generate_archive(reference))
    print(f"Generated {args.output} using reference date {reference}.")

if __name__ == "__main__":
    main()
