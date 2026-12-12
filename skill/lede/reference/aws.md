# Lede reference: AWS icons
A node kind that starts with `aws-` shows that service's official AWS icon in place of the kind tag, when the page is built with `--icons DIR`.
```
diagram site dir=LR title="Request path"
site: users "Visitors" aws-users
site: cdn "Amazon CloudFront" aws-cloudfront "flat-rate plan" focus
site: web "Amazon S3" aws-s3 "static site"
site: fn "AWS Lambda" aws-lambda "collector"
site: users -> cdn -> web
site: cdn -> fn : /api/*
site: group cloud "AWS Cloud" kind=aws-cloud cdn, region
site: group region "us-west-2" kind=aws-region web, fn
```
The name is the service's in lower case with hyphens, without "Amazon" or "AWS": `aws-lambda`, `aws-cloudfront`, `aws-dynamodb`, `aws-api-gateway`, `aws-cognito`, `aws-eventbridge`, `aws-cloudformation`, `aws-cloudwatch`, `aws-route-53`, `aws-waf`.
Short forms: `aws-s3`, `aws-iam`, `aws-sqs`, `aws-sns`, `aws-ses`, `aws-kms`, `aws-acm`, `aws-cfn`, `aws-ssm`, `aws-ecs`, `aws-eks`, `aws-ecr`, `aws-elb`. People and things outside AWS: `aws-users`, `aws-user`, `aws-client`, `aws-internet`, `aws-git-repository`.
`kind=` on a group draws it as AWS draws that boundary, with its line and (under `--icons`) its corner icon: `aws-cloud`, `aws-account`, `aws-region`, `aws-az`, `aws-vpc`, `aws-public-subnet`, `aws-private-subnet`, `aws-security-group`, `aws-auto-scaling-group`, `aws-data-center`. Nest them as AWS does (cloud or account, region, VPC, AZ, subnet) and draw only the boundaries the reader needs.
Label the node with the official name ("Amazon S3", "AWS Lambda") and say what it does here in the sub label. One node per service, not per resource; at most 12 nodes.
Build with `lede build page.lede --icons DIR`, DIR being a local copy of the AWS Architecture Icons package (Lede ships none). `lede check page.lede --icons DIR` warns `diagram-icon` for a name with no icon; without `--icons` the kind shows as a tag.
<!-- teaches: aws icons -->
