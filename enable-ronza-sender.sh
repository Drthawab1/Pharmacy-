#!/usr/bin/env bash
# Run once from the repository in Google Cloud Shell as a Ronza project administrator.
set -euo pipefail
project=ronza-pharmacy
sender=ronza-notify-sender
email="$sender@$project.iam.gserviceaccount.com"
role_id=ronzaReceiptDelivery
role="projects/$project/roles/$role_id"
permissions=cloudmessaging.messages.create,datastore.entities.get,datastore.entities.list
cert="$(dirname "$0")/ronza-notify-public.pem"
expected=B8:8A:80:B6:A8:C0:6E:B1:C9:A7:62:DA:DE:7E:96:24:FA:D8:76:A1:76:3C:32:B2:4D:E2:16:54:B5:B3:D5:30
actual=$(openssl x509 -in "$cert" -noout -sha256 -fingerprint)
[[ "${actual#*=}" == "$expected" ]] || { echo 'Unexpected public certificate.' >&2; exit 1; }

gcloud services enable iam.googleapis.com --project="$project"
if ! gcloud iam service-accounts describe "$email" --project="$project" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$sender" --display-name="Ronza receipt notification sender" --project="$project"
fi

if gcloud iam roles describe "$role_id" --project="$project" --format=json >/dev/null 2>&1; then
  existing=$(gcloud iam roles describe "$role_id" --project="$project" --format=json)
  EXPECTED_PERMISSIONS="$permissions" python3 -c 'import json,os,sys; r=json.load(sys.stdin); assert not r.get("deleted") and r.get("stage")!="DISABLED" and set(r["includedPermissions"])==set(os.environ["EXPECTED_PERMISSIONS"].split(",")), "Existing role differs. Check with the project administrator."' <<< "$existing"
else
  gcloud iam roles create "$role_id" --project="$project" --title="Ronza receipt delivery" --permissions="$permissions" --stage=GA
fi

# A second invocation must not add another key. Check existing keys by their public certificates.
key_names=$(gcloud iam service-accounts keys list --iam-account="$email" --managed-by=user --format='value(name)' --project="$project")
if [[ -z "$key_names" ]]; then
  gcloud iam service-accounts keys upload "$cert" --iam-account="$email" --project="$project"
else
  tmp_dir=$(mktemp -d)
  trap 'rm -rf -- "$tmp_dir"' EXIT
  match=false
  while IFS= read -r name; do
    gcloud beta iam service-accounts keys get-public-key "${name##*/}" --iam-account="$email" --output-file="$tmp_dir/public.pem" --project="$project" --quiet
    found=$(openssl x509 -in "$tmp_dir/public.pem" -noout -sha256 -fingerprint)
    if [[ "${found#*=}" == "$expected" ]]; then match=true; break; fi
    rm -f "$tmp_dir/public.pem"
  done <<< "$key_names"
  [[ "$match" == true ]] || { echo 'Another key is configured for this account. Review it before proceeding.' >&2; exit 1; }
fi
gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$email" --role="$role" --condition=None --format='value(etag)'
echo 'Ronza sender authorized. The Worker will verify Firestore and FCM automatically.'
