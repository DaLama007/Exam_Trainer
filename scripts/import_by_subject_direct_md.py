"""
Direct PDF to Markdown importer.
Converts PDFs to markdown and stores with is_processed=true.
"""
from __future__ import annotations

import json
import os
import sys
import hashlib
import re
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

try:
    from pypdf import PdfReader
except ImportError as exc:
    print("Missing dependency: pypdf. Install it with: python -m pip install pypdf", file=sys.stderr)
    raise SystemExit(1) from exc


ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / ".env"
SOURCE_ROOT = ROOT / "by_subject"

SUBJECT_MAP = {
    "AMINF": "AMINF",
    "SCIPR": "SCIPR",
    "TEINN": "TEINN",
    "PHYSI": "PHYSI",
    "ECOFI": "ECOFI",
    "ANGLA": "ANGLA",
    "ALLEM": "ALLEM",
    "COMME": "COMME",
    "CMPRM (COMME)": "COMME",
    "FRANC": "FRANC",
    "MATH1": "MATH1",
    "MATHE1": "MATH1",
    "MATHE (MATH1)": "MATH1",
    "MATH2": "MATH2",
    "MATHE2": "MATH2",
    "PHILO": "PHILO",
    # LATIN has no mapping - will be skipped
}


def load_env_file(path: Path) -> None:
    if not path.exists():
        return

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def get_env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise SystemExit(f"Missing required environment variable: {name}")
    return value


def safe_storage_name(source_path: str, filename: str) -> str:
    digest = hashlib.sha1(source_path.encode("utf-8")).hexdigest()[:12]
    normalized = unicodedata.normalize("NFKD", filename).encode("ascii", "ignore").decode("ascii")
    normalized = re.sub(r"[^A-Za-z0-9._-]+", "_", normalized).strip("._-")
    if not normalized:
        normalized = "document.pdf"
    return f"{digest}-{normalized}"


def extract_pdf_text(pdf_path: Path) -> str:
    """Extract text from PDF."""
    reader = PdfReader(str(pdf_path))
    extracted_pages: list[str] = []

    for i, page in enumerate(reader.pages, 1):
        page_text = page.extract_text() or ""
        if page_text.strip():
            extracted_pages.append(f"## Page {i}\n\n{page_text}")

    return "\n\n".join(extracted_pages)


def text_to_markdown(text: str, title: str) -> str:
    """Convert extracted PDF text to markdown format."""
    lines = []
    
    # Title
    lines.append(f"# {title}\n")
    
    # Process text
    lines.append(text)
    
    return "\n".join(lines)


def http_request(
    method: str,
    url: str,
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
) -> tuple[int, str, dict[str, str]]:
    request = urllib.request.Request(url, data=data, method=method)
    for key, value in (headers or {}).items():
        request.add_header(key, value)

    try:
        with urllib.request.urlopen(request) as response:
            body = response.read().decode("utf-8")
            return response.status, body, dict(response.headers.items())
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", errors="replace")
        return error.code, body, dict(error.headers.items())


def supabase_headers(service_role_key: str) -> dict[str, str]:
    return {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


def rest_base_url(supabase_url: str) -> str:
    return supabase_url.rstrip("/")


def get_existing_document_id(
    supabase_url: str,
    service_role_key: str,
    source_path: str,
) -> str | None:
    query = urllib.parse.urlencode(
        {
            "select": "id",
            "source_path": f"eq.{source_path}",
            "limit": "1",
        },
        quote_via=urllib.parse.quote,
    )
    status, body, _ = http_request(
        "GET",
        f"{rest_base_url(supabase_url)}/rest/v1/documents?{query}",
        {
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
        },
    )

    if status >= 400:
        raise SystemExit(f"Failed to check existing documents for {source_path}: {body}")

    rows = json.loads(body or "[]")
    if rows:
        return rows[0]["id"]
    return None


def clear_documents(supabase_url: str, service_role_key: str) -> None:
    """Clear all documents and chunks from the database."""
    # Fetch all existing documents and delete them
    print("[Clearing] Fetching all documents to delete...\n")
    status, body, _ = http_request(
        "GET",
        f"{rest_base_url(supabase_url)}/rest/v1/documents?select=id",
        {
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
        },
    )
    if status >= 400:
        print(f"  Warning: Could not fetch existing documents: {body}")
        return
    
    docs = json.loads(body or "[]")
    if not docs:
        print("  ✓ No existing documents to delete\n")
        return
    
    # Delete documents in batches
    for doc in docs:
        status, body, _ = http_request(
            "DELETE",
            f"{rest_base_url(supabase_url)}/rest/v1/documents?id=eq.{doc['id']}",
            supabase_headers(service_role_key),
        )
        if status >= 400:
            print(f"  Warning: Could not delete doc {doc['id']}: {body}")
    
    print(f"  ✓ Deleted {len(docs)} documents\n")


def upload_to_storage(
    supabase_url: str,
    service_role_key: str,
    bucket: str,
    object_path: str,
    file_bytes: bytes,
    content_type: str = "application/pdf",
) -> None:
    encoded_path = "/".join(urllib.parse.quote(part, safe="") for part in object_path.split("/"))
    status, body, _ = http_request(
        "POST",
        f"{rest_base_url(supabase_url)}/storage/v1/object/{bucket}/{encoded_path}",
        {
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
            "Content-Type": content_type,
            "x-upsert": "true",
        },
        data=file_bytes,
    )

    if status >= 400:
        raise RuntimeError(body)


def insert_document(
    supabase_url: str,
    service_role_key: str,
    payload: dict[str, object],
) -> dict[str, object]:
    status, body, _ = http_request(
        "POST",
        f"{rest_base_url(supabase_url)}/rest/v1/documents",
        supabase_headers(service_role_key),
        data=json.dumps(payload).encode("utf-8"),
    )

    if status >= 400:
        raise RuntimeError(body)

    rows = json.loads(body or "[]")
    if not rows:
        raise RuntimeError("Document insert did not return a row")
    return rows[0]


def insert_chunks(
    supabase_url: str,
    service_role_key: str,
    rows: list[dict[str, object]],
) -> None:
    if not rows:
        return

    status, body, _ = http_request(
        "POST",
        f"{rest_base_url(supabase_url)}/rest/v1/document_chunks",
        supabase_headers(service_role_key),
        data=json.dumps(rows).encode("utf-8"),
    )

    if status >= 400:
        raise RuntimeError(body)


def main() -> int:
    load_env_file(ENV_FILE)

    supabase_url = get_env("NEXT_PUBLIC_SUPABASE_URL")
    service_role_key = get_env("SUPABASE_SERVICE_ROLE_KEY")

    if not SOURCE_ROOT.exists():
        raise SystemExit(f"Source folder not found: {SOURCE_ROOT}")

    # Clear existing documents
    clear_documents(supabase_url, service_role_key)

    pdf_files = sorted(SOURCE_ROOT.rglob("*.pdf"))
    if not pdf_files:
        print(f"No PDF files found under {SOURCE_ROOT}")
        return 0

    skipped_folders: set[str] = set()
    imported = 0
    skipped = 0

    for pdf_path in pdf_files:
        try:
            relative_path = pdf_path.relative_to(SOURCE_ROOT)
        except ValueError:
            print(f"Skipping unexpected path: {pdf_path}")
            skipped += 1
            continue

        folder_name = relative_path.parts[0]
        subject_id = SUBJECT_MAP.get(folder_name)
        if not subject_id:
            skipped_folders.add(folder_name)
            skipped += 1
            continue

        source_path = relative_path.as_posix()
        title = pdf_path.stem
        storage_name = safe_storage_name(source_path, pdf_path.name)

        print(f"[import] {source_path}")
        file_bytes = pdf_path.read_bytes()
        
        # Upload PDF to storage
        upload_to_storage(
            supabase_url,
            service_role_key,
            "subject-documents",
            f"{subject_id}/{storage_name}",
            file_bytes,
        )

        # Extract PDF text and convert to markdown
        pdf_text = extract_pdf_text(pdf_path)
        if not pdf_text:
            pdf_text = f"[No extractable text found in PDF: {title}]"
        
        markdown_content = text_to_markdown(pdf_text, title)

        # Create document with is_processed=true since we're storing markdown directly
        document_row = insert_document(
            supabase_url,
            service_role_key,
            {
                "subject_id": subject_id,
                "title": title,
                "content": markdown_content,  # Store markdown directly
                "type": "exam",
                "tags": [folder_name],
                "source_path": source_path,
                "source_type": "pdf",
                "is_processed": True,  # Already processed
            },
        )

        # Create minimal chunks for now (semantic chunking will be done on frontend)
        chunk_rows = [
            {
                "document_id": document_row["id"],
                "subject_id": subject_id,
                "chunk_index": 0,
                "content": markdown_content,
                "section_title": title,
            }
        ]
        insert_chunks(supabase_url, service_role_key, chunk_rows)

        imported += 1
        print(f"  → Document ID: {document_row['id']}")

    print(f"\nImported {imported} PDFs; skipped {skipped}.")
    if skipped_folders:
        print("Skipped folders not mapped to app subjects:")
        for folder_name in sorted(skipped_folders):
            print(f"- {folder_name}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
